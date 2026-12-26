import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { rzp, stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, deliver, pack, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { cancelUnacceptedOrders } from "../../src/lib/seller-orders"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { ORDER_CARE_MODULE } from "../../src/modules/order-care"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"
import { SELLER_MODULE } from "../../src/modules/seller"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const url = "/seller/v1/orders"

// The seller's order queue: accept, decline, and cancel when not accepted in time (#113, lifecycles §2, §4).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let kochi: Who
    let blr: Who
    let codes: string[]
    let signUp: (phone: string) => Promise<Who>

    const sellerLogin = async (sellerId: string, email: string): Promise<Who> => {
      const container = getContainer()
      const user = await (container.resolve(SELLER_MODULE) as any).createSellerUsers({ email, phone: "9847012345", seller_id: sellerId, status: "active", email_verified_at: new Date(), role: "owner" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      return { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: SELLER_ACTOR, auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret as string, expiresIn: "1h" })}` } }
    }
    const groups = () => getContainer().resolve(ORDER_GROUP_MODULE) as any
    const setAcceptBy = async (orderId: string, accept_by: Date | null) => {
      const [t] = await groups().listOrderTerms({ order_id: orderId })
      await groups().updateOrderTerms({ id: t.id, accept_by })
    }
    const reserved = async (title: string) => {
      const [level] = await getContainer().resolve(Modules.INVENTORY).listInventoryLevels({ inventory_item_id: shop.inventory[title] })
      return Number(level.reserved_quantity)
    }
    const told = async (sellerId: string, template: string, n = 1) => {
      const read = () => getContainer().resolve(Modules.NOTIFICATION).listNotifications({ resource_id: sellerId, template } as any, { select: ["to", "template", "data"] })
      for (let i = 0; i < 40; i++) {
        const rows = await read()
        if (rows.length >= n) return rows
        await new Promise((r) => setTimeout(r, 250))
      }
      return read()
    }
    const tab = async (who: Who, name: string) => (await api.get(`${url}?tab=${name}`, who)).data
    const pkgOf = (group: { allocations: { order_id: string; seller_id: string | null }[] }, sellerId: string) => group.allocations.find((a) => a.seller_id === sellerId)!.order_id

    beforeEach(async () => {
      stubRazorpay()
      shop = await setUpShop(getContainer(), [["blr", "Saree", 2000], ["kochi", "Mundu", 1500]])
      kochi = await sellerLogin(shop.sellers.kochi, "anu@kochi.test")
      blr = await sellerLogin(shop.sellers.blr, "ravi@blr.test")
      codes = []
      const notifications = getContainer().resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      signUp = shopper(api, shop.store, codes)
    })
    afterEach(() => jest.restoreAllMocks())

    it("shows each seller only their own package, without the shopper's contact details, and accepts it once", async () => {
      const asha = await signUp("9811111111")
      const { orderId, group } = await placeOrder(api, getContainer(), shop, ["Saree", "Mundu"], asha)
      const mundu = pkgOf(group, shop.sellers.kochi)
      const saree = pkgOf(group, shop.sellers.blr)

      const { orders, counts, count } = await tab(kochi, "new")
      expect(count).toBe(1)
      expect(counts).toEqual({ new: 1, to_pack: 0, ready_to_ship: 0, shipped: 0, returns: 0, cancelled: 0 })
      expect(orders[0]).toMatchObject({
        order_id: mundu,
        status: "placed",
        label: "New order",
        customer: { first_name: "Asha", city: "Bengaluru", postal_code: "560034" },
        cod: false,
        total: Number(group.allocations.find((a) => a.order_id === mundu)!.amount),
        items: [{ title: "Mundu", quantity: 1 }],
        can_accept: true,
        can_decline: true,
      })
      expect(new Date(orders[0].accept_by).getTime()).toBeGreaterThan(Date.now())
      expect(JSON.stringify(orders)).not.toMatch(/Church|9800000000|asha@example|"K"/)
      expect((await tab(blr, "new")).orders.map((o: Row) => o.order_id)).toEqual([saree])

      // Told about it, with the time to accept by.
      const [mail] = await told(shop.sellers.kochi, "seller-new-order")
      expect(mail).toMatchObject({ to: "anu@kochi.test", data: { order_number: orders[0].number } })

      const dash = (await api.get("/seller/v1/dashboard", kochi)).data.dashboard
      expect(dash.orders.new).toBe(1)
      expect(dash.todos[0]).toMatchObject({ kind: "new_orders", title: "Accept 1 new order" })

      // Someone else's order, signed out, a shopper, bad input.
      for (const move of ["accept", "decline"]) {
        const body = move === "decline" ? { reason: "out_of_stock" } : {}
        expect((await api.post(`${url}/${saree}/${move}`, body, kochi).catch(fail)).status).toBe(404)
        expect((await api.post(`${url}/${mundu}/${move}`, body).catch(fail)).status).toBe(401)
        expect((await api.post(`${url}/${mundu}/${move}`, body, asha).catch(fail)).status).toBe(401)
        expect((await api.post(`${url}/order_nope/${move}`, body, kochi).catch(fail)).status).toBe(404)
      }
      expect((await api.get(`${url}?tab=all`, kochi).catch(fail)).status).toBe(400)
      expect((await api.get(`${url}?limit=500`, kochi).catch(fail)).status).toBe(400)

      const accepted = await api.post(`${url}/${mundu}/accept`, {}, kochi)
      expect(accepted.data.order).toMatchObject({ status: "accepted", label: "To pack", accept_by: null, can_accept: false, can_decline: true })
      expect((await api.post(`${url}/${mundu}/accept`, {}, kochi)).status).toBe(200)
      expect((await tab(kochi, "to_pack")).orders.map((o: Row) => o.order_id)).toEqual([mundu])
      expect((await api.get("/seller/v1/dashboard", kochi)).data.dashboard.todos[0]).toMatchObject({ kind: "to_ship", title: "1 order to ship" })

      const detail = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order
      expect(detail.status).toBe("in_progress")
      const p = detail.packages.find((x: Row) => x.order_id === mundu)
      expect(p).toMatchObject({ status: "accepted", label: "Seller is packing", cancel: { option: "instant" } })
      expect(p.steps.map((s: Row) => s.key)).toEqual(["placed", "accepted", "packed", "shipped", "delivered"])

      // The shopper can still cancel until it is packed; the seller hears about it and can't accept it back.
      await api.post(`/store/v1/orders/${orderId}/packages/${mundu}/cancel`, { reason: "changed_mind" }, asha)
      expect((await tab(kochi, "cancelled")).orders[0]).toMatchObject({ order_id: mundu, cancellation: { by: "shopper", reason: "Changed my mind" }, can_accept: false, can_decline: false })
      expect(await told(shop.sellers.kochi, "seller-order-cancelled")).toHaveLength(1)
      expect((await api.post(`${url}/${mundu}/accept`, {}, kochi).catch(fail)).status).toBe(400)
    })

    it("keeps the courier's steps once an accepted order ships", async () => {
      const container = getContainer()
      const admin = await adminHeaders(container)
      const asha = await signUp("9855555555")
      const { orderId, group } = await placeOrder(api, container, shop, ["Mundu"], asha)
      const pkg = group.allocations[0].order_id
      await api.post(`${url}/${pkg}/accept`, {}, kochi)
      await api.post(`/admin/v1/packages/${pkg}/shipment`, { courier_name: "Delhivery", awb: "DL1234567", tracking_url: "https://track.example.com/DL1234567" }, admin)
      await api.post(`/admin/v1/packages/${pkg}/shipment/events`, { step: "out_for_delivery" }, admin)
      const p = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order.packages[0]
      expect(p).toMatchObject({ status: "out_for_delivery", tracking: { courier: "Delhivery", number: "DL1234567" } })
      expect(p.steps.map((s: Row) => s.key)).toEqual(["placed", "accepted", "packed", "shipped", "out_for_delivery", "delivered"])
      expect((await tab(kochi, "shipped")).orders).toMatchObject([{ order_id: pkg, status: "out_for_delivery", label: "Out for delivery" }])
      expect((await api.post(`${url}/${pkg}/decline`, { reason: "out_of_stock" }, kochi).catch(fail)).status).toBe(400)
    })

    it("lets a seller say they can't fulfil it: cancelled, stock released, refunded once", async () => {
      const asha = await signUp("9822222222")
      const { orderId, group } = await placeOrder(api, getContainer(), shop, ["Saree", "Mundu"], asha)
      const mundu = pkgOf(group, shop.sellers.kochi)
      const share = Math.round(Number(group.allocations.find((a) => a.order_id === mundu)!.amount) * 100)
      const decline = (body: Row) => api.post(`${url}/${mundu}/decline`, body, kochi)
      expect((await decline({}).catch(fail)).status).toBe(400)
      expect((await decline({ reason: "other" }).catch(fail)).status).toBe(400)
      expect((await decline({ reason: "not_accepted" }).catch(fail)).status).toBe(400)
      expect((await decline({ reason: "out_of_stock", seller_id: shop.sellers.blr }).catch(fail)).status).toBe(400)

      expect((await decline({ reason: "out_of_stock", note: "Sold at the shop" })).data.order).toMatchObject({ status: "cancelled", cancellation: { by: "seller", reason: "Out of stock" } })
      expect(rzp.refunds).toEqual([share])
      expect(await reserved("Mundu")).toBe(0)
      expect(await reserved("Saree")).toBe(1)
      expect((await decline({ reason: "out_of_stock" }).catch(fail)).status).toBe(400)
      expect(rzp.refunds).toHaveLength(1)

      const care = getContainer().resolve(ORDER_CARE_MODULE) as any
      const [row] = await care.listPackageCancellations({ order_id: mundu })
      expect(row).toMatchObject({ requested_by: "seller", reason: "out_of_stock", note: "Sold at the shop", decided_by: null })
      const detail = (await api.get(`/store/v1/orders/${orderId}`, asha)).data.order
      expect(detail.packages.find((x: Row) => x.order_id === mundu).cancel).toMatchObject({ status: "cancelled", reason: "Out of stock", note: null, refund: { status: "refunded" } })
      expect(JSON.stringify(detail)).not.toContain("Sold at the shop")
    })

    it("cancels and refunds orders not accepted in time, and leaves every other order alone", async () => {
      const container = getContainer()
      const asha = await signUp("9833333333")
      const place = async (method: "online" | "cod" = "online") => {
        const o = await placeOrder(api, container, shop, ["Mundu"], asha, method)
        return { ...o, pkg: o.group.allocations[0].order_id }
      }
      const past = new Date(Date.now() - 60_000)
      const late = await place()
      const lateCod = await place("cod")
      const accepted = await place()
      const packed = await place()
      const old = await place()
      const inTime = await place()
      await api.post(`${url}/${accepted.pkg}/accept`, {}, kochi)
      await pack(container, packed.pkg)
      for (const o of [late, lateCod, accepted, packed]) await setAcceptBy(o.pkg, past)
      await setAcceptBy(old.pkg, null)
      await setAcceptBy(inTime.pkg, new Date(Date.now() + 60_000))
      expect(await reserved("Mundu")).toBeGreaterThanOrEqual(5)

      expect(await cancelUnacceptedOrders(container)).toEqual({ cancelled: 2, failed: 0 })
      expect(rzp.refunds).toEqual([Math.round(Number(late.group.allocations[0].amount) * 100)])
      const { orders, counts } = await tab(kochi, "cancelled")
      expect(orders.map((o: Row) => o.order_id).sort()).toEqual([late.pkg, lateCod.pkg].sort())
      expect(orders[0].cancellation).toEqual({ by: "system", reason: "The seller didn't accept it in time" })
      expect(counts).toMatchObject({ new: 2, to_pack: 1, ready_to_ship: 1, cancelled: 2 })
      const view = (await api.get(`/store/v1/orders/${late.orderId}`, asha)).data.order
      expect(view).toMatchObject({ status: "cancelled", packages: [{ cancel: { reason: "The seller didn't accept it in time", refund: { status: "refunded" } } }] })
      const mails = await told(shop.sellers.kochi, "seller-order-cancelled", 2)
      expect(mails).toHaveLength(2)
      expect(mails[0].data).toMatchObject({ not_accepted: true })

      // Again: nothing left to do, no second refund.
      expect(await cancelUnacceptedOrders(container)).toEqual({ cancelled: 0, failed: 0 })
      expect(rzp.refunds).toHaveLength(1)
    })

    it("keeps a packed order from being declined, moves tabs with the package, and lets the admin set the time", async () => {
      const container = getContainer()
      const asha = await signUp("9844444444")
      const one = (await placeOrder(api, container, shop, ["Mundu"], asha)).group.allocations[0].order_id
      const two = (await placeOrder(api, container, shop, ["Mundu"], asha)).group.allocations[0].order_id
      await pack(container, one)
      await deliver(container, two)
      expect((await tab(kochi, "ready_to_ship")).orders).toMatchObject([{ order_id: one, status: "packed", can_decline: false }])
      expect((await tab(kochi, "shipped")).orders).toMatchObject([{ order_id: two, status: "delivered", label: "Delivered", dispatch_by: null, late: false }])
      expect((await api.post(`${url}/${one}/decline`, { reason: "out_of_stock" }, kochi).catch(fail)).status).toBe(400)
      expect((await api.post(`${url}/${one}/accept`, {}, kochi).catch(fail)).status).toBe(400)

      const admin = await adminHeaders(container)
      const { data } = await api.get("/admin/v1/brand-configs", admin)
      const id = data.brand_configs[0].id
      expect((await api.post(`/admin/v1/brand-configs/${id}`, { dispatch_rules: { holidays: [], accept_hours: 0 } }, admin).catch(fail)).status).toBe(400)
      expect((await api.post(`/admin/v1/brand-configs/${id}`, { dispatch_rules: { holidays: [], accept_hours: 24 } }, admin)).status).toBe(200)
      const three = (await placeOrder(api, container, shop, ["Mundu"], asha)).group.allocations[0].order_id
      const [t] = await groups().listOrderTerms({ order_id: three })
      // 24 working hours is 3 full working days, so at least 2 nights away.
      expect(new Date(t.accept_by).getTime() - Date.now()).toBeGreaterThan(48 * 3_600_000)
    })
  },
})
