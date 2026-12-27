import sharp from "sharp"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { rzp, stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, deliver, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"
import { STARTING_MONEY_RULES } from "../../src/lib/money-rules"

jest.setTimeout(5 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const paise = (n: number) => Math.round(n * 100)

// Who pays when a package comes back (#267, lifecycles §4.1), from the order's own rules.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let asha: Who
    let admin: Who

    beforeEach(async () => {
      stubRazorpay()
      const container = getContainer()
      shop = await setUpShop(container, [["blr", "Saree", 2000], ["blr", "Dupatta", 800]])
      const codes: string[] = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      asha = await shopper(api, shop.store, codes)("9811111111")
      admin = await adminHeaders(container)
    })
    afterEach(() => jest.restoreAllMocks())

    const buy = async (lines: string[], method: "online" | "cod" = "online") => {
      const { orderId, group } = await placeOrder(api, getContainer(), shop, lines, asha, method)
      const pkg = group.allocations[0].order_id as string
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["shipping_total", "item_total", "items.id", "items.product_title", "items.total"], filters: { id: pkg } })
      const o = data[0] as Row
      await deliver(getContainer(), pkg)
      return { orderId, pkg, delivery: Number(o.shipping_total), items: Object.fromEntries(o.items.map((i: Row) => [i.product_title, { id: i.id, total: Number(i.total) }])) as Record<string, { id: string; total: number }> }
    }
    const photo = async () => {
      const fd = new FormData()
      fd.append("file", new Blob([new Uint8Array(await sharp({ create: { width: 24, height: 24, channels: 3, background: "#c33" } }).png().toBuffer())]), "photo.png")
      return (await api.post("/store/v1/return-photos", fd, asha)).data.photo.id as string
    }
    /** Returns the items and takes them to accepted; the shopper's view of the refund. */
    const giveBack = async (o: Awaited<ReturnType<typeof buy>>, reasons: Record<string, string>, extra: Row = {}) => {
      const items = await Promise.all(Object.entries(reasons).map(async ([title, reason]) => ({ line_item_id: o.items[title].id, quantity: 1, reason, photo_ids: reason === "damaged" ? [await photo(), await photo()] : [] })))
      const r = (await api.post(`/store/v1/orders/${o.orderId}/packages/${o.pkg}/returns`, { items, pickup: { type: "delivery" }, ...extra }, asha)).data.return
      if (r.status !== "approved") await api.post(`/admin/v1/returns/${r.id}/status`, { to: "approved" }, admin)
      for (const to of ["pickup_scheduled", "picked_up", "received", "accepted"]) await api.post(`/admin/v1/returns/${r.id}/status`, { to }, admin)
      return (await api.get(`/store/v1/orders/${o.orderId}`, asha)).data.order.packages[0].return.refund as Row
    }

    it("takes the courier both ways and the payment charge off a change of mind, and shows the shopper the sum", async () => {
      const o = await buy(["Saree"])
      const { data } = await api.get(`/store/v1/orders/${o.orderId}/packages/${o.pkg}/return-options`, asha)
      expect(data.return_options.reasons.find((r: Row) => r.code === "changed_mind")).toMatchObject({ label: "I changed my mind", refund_case: "return_changed_mind", photos_required: false })
      expect(data.return_options.refund_terms.return_changed_mind).toMatch(/We take ₹80 for the courier back and the payment charge \(2.36%.*The delivery charge isn't refunded/)
      expect(o.delivery).toBeGreaterThan(0)
      const refund = await giveBack(o, { Saree: "changed_mind" })
      const gateway = Math.round((paise(o.items.Saree.total) + paise(o.delivery)) * 0.0236) / 100
      const amount = Math.round((o.items.Saree.total - 80 - gateway) * 100) / 100
      expect(refund).toMatchObject({ status: "refunded", amount, breakdown: { items: o.items.Saree.total, delivery: 0, return_courier: 80, gateway } })
      expect(rzp.refunds).toEqual([paise(amount)])
    })

    it("gives everything back for a damaged package, and only the item's price when part of it comes back", async () => {
      const whole = await buy(["Saree"])
      expect(await giveBack(whole, { Saree: "damaged" })).toMatchObject({ amount: Math.round((whole.items.Saree.total + whole.delivery) * 100) / 100, breakdown: { delivery: whole.delivery, return_courier: 0, gateway: 0 } })
      const partial = await buy(["Saree", "Dupatta"])
      expect(await giveBack(partial, { Dupatta: "damaged" })).toMatchObject({ amount: partial.items.Dupatta.total, breakdown: { delivery: 0 } })
    })

    it("takes no payment charge on cash on delivery, and a new rule only counts for later orders", async () => {
      const earlier = await buy(["Saree"], "cod")
      const rules = structuredClone(STARTING_MONEY_RULES)
      rules.costs.return_courier = 60
      rules.cases.return_changed_mind.return = { shopper: 50, seller: 50 }
      const over = structuredClone(rules)
      over.cases.return_changed_mind.return = { shopper: 80, seller: 50 }
      expect((await api.post("/admin/v1/money-rules", { rules: over }, admin).catch(fail)).status).toBe(400)
      await api.post("/admin/v1/money-rules", { rules }, admin)
      expect((await api.get("/store/v1/brand-config", shop.store)).data.refund_terms.return_changed_mind).toMatch(/We take ₹30 for the courier back/)

      const upi = { upi_id: "asha@okicici" }
      expect(await giveBack(earlier, { Saree: "changed_mind" }, upi)).toMatchObject({ status: "pending_payout", amount: earlier.items.Saree.total - 80, breakdown: { return_courier: 80, gateway: 0 } })
      const groups = getContainer().resolve(ORDER_GROUP_MODULE) as any
      const [terms] = await groups.listOrderTerms({ order_id: earlier.pkg })
      expect(terms.money_rules.costs.return_courier).toBe(80)
    })
  },
})
