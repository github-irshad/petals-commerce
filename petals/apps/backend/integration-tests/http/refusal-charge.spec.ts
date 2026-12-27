import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { STARTING_MONEY_RULES } from "../../src/lib/money-rules"
import { recordRefusal, settleRefusals } from "../../src/lib/order-care/refusals"
import { undeliveredShipment } from "../../src/lib/order-care/undelivered"
import { runPayouts } from "../../src/lib/payouts/run"
import { ORDER_CARE_MODULE } from "../../src/modules/order-care"
import { PAYOUT_MODULE } from "../../src/modules/payout"

jest.setTimeout(6 * 60 * 1000)

type Row = Record<string, any>
const COURIER = { courier_name: "Delhivery", awb: "dl1234567", tracking_url: "https://track.example.com/DL1234567" }
const fail = (error: { response: { status: number; data: Row } }) => error.response

// A refused cash on delivery package is charged on the shopper's next order (#271).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let signUp: (phone: string) => Promise<Who>
    let asha: Who
    let admin: Who

    beforeEach(async () => {
      stubRazorpay()
      const container = getContainer()
      shop = await setUpShop(container, [["blr", "Saree", 2000], ["kochi", "Mundu", 1500]])
      const codes: string[] = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      signUp = shopper(api, shop.store, codes)
      asha = await signUp("9811111111")
      admin = await adminHeaders(container)
    })
    afterEach(() => jest.restoreAllMocks())

    const care = () => getContainer().resolve(ORDER_CARE_MODULE) as any
    const setting = (charge_next_order: boolean) => api.post("/admin/v1/money-rules", { rules: { ...STARTING_MONEY_RULES, refusals: { charge_next_order } } }, admin)
    const buy = (lines: string[], who: Who, method: "online" | "cod") => placeOrder(api, getContainer(), shop, lines, who, method)
    const back = async (pkg: string, ndr_reason: string) => {
      await api.post(`/admin/v1/packages/${pkg}/shipment`, COURIER, admin)
      for (const body of [{ step: "out_for_delivery" }, { step: "delivery_attempted", ndr_reason }, { step: "rto_initiated" }, { step: "rto_delivered" }]) await api.post(`/admin/v1/packages/${pkg}/shipment/events`, body, admin)
    }
    /** Buys with cash on delivery and refuses it at the door; returns the recorded charge. */
    const refuse = async (who: Who) => {
      const o = await buy(["Saree"], who, "cod")
      const pkg = o.group.allocations[0].order_id
      await back(pkg, "refused")
      for (let n = 0; n < 50; n++) {
        const [row] = await care().listRefusalCharges({ order_id: pkg })
        if (row) return { orderId: o.orderId, pkg, charge: row as Row }
        await new Promise((r) => setTimeout(r, 100))
      }
      throw new Error("The refusal wasn't recorded")
    }
    const detail = async (id: string, who: Who) => (await api.get(`/store/v1/orders/${id}`, who)).data.order as Row
    const cartOf = async (who: Who) => {
      const { data } = await api.post("/store/carts", { region_id: shop.regionId, email: "asha@example.com" }, who)
      const id = data.cart.id as string
      await api.post(`/store/carts/${id}/line-items`, { variant_id: shop.variants.Saree, quantity: 1 }, who)
      await api.post(`/store/carts/${id}`, { shipping_address: { first_name: "Asha", last_name: "K", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, who)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${id}`, who)
      const deliver = () => api.post(`/store/carts/${id}/shipping-methods`, { option_id: opts.shipping_options[0].id }, who)
      await deliver()
      const lines = async () => ((await api.get(`/store/carts/${id}`, who)).data.cart.items as Row[]).filter((i) => i.metadata?.sbm_refusal_charge)
      return { id, deliver, lines, total: async () => (await api.get(`/store/carts/${id}`, who)).data.cart.total as number }
    }

    const cartOfLines = async (id: string) => ((await api.get(`/store/carts/${id}`, asha)).data.cart.items as Row[]).filter((i) => i.metadata?.sbm_refusal_charge).map((i) => i.unit_price)

    it("records it once, adds it to the next order as its own line, and gives each side its share back when paid", async () => {
      const container = getContainer()
      expect((await api.get("/store/v1/brand-config", shop.store)).data.refund_terms.refused_cod).toBeUndefined()
      await setting(true)
      expect((await api.get("/store/v1/brand-config", shop.store)).data.refund_terms.refused_cod).toMatch(/added to your next order/)

      const { orderId, pkg, charge } = await refuse(asha)
      const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["shipping_total"], filters: { id: pkg } })
      const { data: terms } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order_terms", fields: ["cod_fee"], filters: { order_id: pkg } })
      expect(Number((terms[0] as Row).cod_fee)).toBe(49)
      // Both couriers, without the cash on delivery fee nobody paid.
      const amount = Number((data[0] as Row).shipping_total) - 49 + 80
      expect(charge).toMatchObject({ status: "owed" })
      expect([Number(charge.amount), Number(charge.seller_share)]).toEqual([amount, amount / 2])
      // The event again, and the catch-up job.
      expect(await recordRefusal(container, (await undeliveredShipment(container, (await api.get(`/admin/v1/packages/${pkg}/shipment`, admin)).data.shipment.id))!)).toBeNull()
      expect(await settleRefusals(container)).toEqual({ recorded: 0, credited: 0 })
      expect((await detail(orderId, asha)).packages[0].refusal_charge).toEqual({ amount, status: "owed" })

      // Cash on delivery is off until it is paid, and says why.
      const cod = await buy(["Saree"], asha, "cod").catch(fail)
      expect(JSON.stringify((cod as Row).data)).toMatch(new RegExp(`Please pay online this time.*order #${charge.order_number}`))

      // The next order, paid online, from another seller too.
      const next = await buy(["Saree", "Mundu"], asha, "online")
      const seen = await detail(next.orderId, asha)
      expect(seen.packages).toHaveLength(2)
      expect(seen.payment.refusal_charges).toEqual([{ order_number: charge.order_number, amount }])
      expect(seen.payment.items).toBe(3500)
      expect(seen.payment.total).toBeCloseTo(3500 + seen.payment.delivery + amount, 2)
      // The packages carry only their own money.
      expect(next.group.allocations.reduce((a, x) => a + Number(x.amount), 0)).toBeCloseTo(3500 + seen.payment.delivery, 2)
      expect((await care().listRefusalCharges({ id: charge.id }))[0]).toMatchObject({ status: "paid", paid_order_group_id: next.group.id })

      // The seller gets their half back once; the refused order's profit shows ours.
      await runPayouts(container, new Date(Date.now() + 86_400_000))
      expect(await settleRefusals(container)).toEqual({ recorded: 0, credited: 1 })
      expect(await settleRefusals(container)).toEqual({ recorded: 0, credited: 0 })
      const ledger = ((await (container.resolve(PAYOUT_MODULE) as any).listPayoutLedgerEntries({ order_id: pkg })) as Row[]).map((e) => Number(e.amount))
      expect(ledger).toContain(amount / 2)
      expect(Math.round(ledger.reduce((a, n) => a + n, 0) * 100)).toBe(0)
      const profit = (await api.get("/admin/v1/order-profit", admin)).data.orders.find((o: Row) => o.id === pkg)
      expect(profit.lines).toMatchObject({ recovered: amount, adjustments: -amount / 2, from_seller: amount / 2 })

      // Paid: nothing on the order after, and cash on delivery is back.
      const after = await buy(["Mundu"], asha, "cod")
      expect((await detail(after.orderId, asha)).payment.refusal_charges).toEqual([])
      expect((await detail(orderId, asha)).packages[0].refusal_charge).toEqual({ amount, status: "paid" })
    })

    it("can be taken off only by our team, and never starts a payment for a total the shopper hasn't seen", async () => {
      await setting(true)
      const { charge } = await refuse(asha)
      const cart = await cartOf(asha)
      const [line] = await cart.lines()
      expect(line).toMatchObject({ title: `Courier cost of refused order #${charge.order_number}`, unit_price: Number(charge.amount), quantity: 1 })
      const total = await cart.total()

      // The shopper takes the line off (or changes it): paying puts it back and asks them to look again.
      await api.delete(`/store/carts/${cart.id}/line-items/${line.id}`, asha)
      const { data: pc } = await api.post("/store/payment-collections", { cart_id: cart.id }, asha)
      const pay = () => api.post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: "pp_razorpay_razorpay" }, asha).catch(fail)
      expect(await pay()).toMatchObject({ status: 400, data: { message: expect.stringMatching(/total has changed/) } })
      expect(await cart.total()).toBe(total)
      expect((await pay()).status).toBe(200)

      // Someone else's bag has none.
      expect(await (await cartOf(await signUp("9822222222"))).lines()).toEqual([])

      // Waived by our team, with a reason, once.
      const waive = (id: string, body: Row, who = admin) => api.post(`/admin/v1/refusal-charges/${id}/waive`, body, who).catch(fail)
      expect((await waive(charge.id, {})).status).toBe(400)
      expect((await waive(charge.id, { note: "Wrong parcel" }, asha)).status).toBe(401)
      expect((await waive("rfch_nope", { note: "Wrong parcel" })).status).toBe(404)
      expect((await waive(charge.id, { note: "Wrong parcel" })).status).toBe(200)
      expect((await waive(charge.id, { note: "Wrong parcel" })).status).toBe(400)
      expect((await api.get("/admin/v1/refusal-charges?status=waived", admin)).data).toMatchObject({ count: 1, charges: [{ id: charge.id, note: "Wrong parcel", amount: Number(charge.amount) }] })
      await cart.deliver()
      expect(await cart.lines()).toEqual([])
      await buy(["Mundu"], asha, "cod")
    })

    it("ends a payment started while signed out when the bag joins an account that owes one", async () => {
      await setting(true)
      const { charge } = await refuse(asha)
      const guest = await cartOf(shop.store)
      const { data: pc } = await api.post("/store/payment-collections", { cart_id: guest.id }, shop.store)
      const pay = (who: Who) => api.post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: "pp_razorpay_razorpay" }, who).catch(fail)
      expect((await pay(shop.store)).status).toBe(200)
      expect((await api.post("/store/v1/carts/mine", { cart_id: guest.id }, asha)).data.cart_id).toBe(guest.id)
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["payment_collection.payment_sessions.id"], filters: { id: guest.id } })
      expect((data[0] as Row).payment_collection.payment_sessions).toEqual([])
      expect(await pay(asha)).toMatchObject({ status: 400, data: { message: expect.stringMatching(/total has changed/) } })
      expect(await cartOfLines(guest.id)).toEqual([Number(charge.amount)])
    })

    it("only records it while the setting is off, and never charges someone who wasn't home", async () => {
      const { orderId, charge } = await refuse(asha)
      expect(charge.status).toBe("not_charged")
      expect((await detail(orderId, asha)).packages[0].refusal_charge).toBeNull()
      // Switched on later: that order was placed without this rule, so it stays uncharged.
      await setting(true)
      expect(await (await cartOf(asha)).lines()).toEqual([])

      const ben = await signUp("9833333333")
      const owed = await refuse(ben)
      expect(owed.charge.status).toBe("owed")
      await setting(false)
      expect(await (await cartOf(ben)).lines()).toEqual([])
      expect((await detail(owed.orderId, ben)).packages[0].refusal_charge).toBeNull()

      await setting(true)
      const cara = await signUp("9844444444")
      const away = (await buy(["Saree"], cara, "cod")).group.allocations[0].order_id
      await back(away, "not_home")
      expect(await settleRefusals(getContainer())).toEqual({ recorded: 0, credited: 0 })
      expect(await care().listRefusalCharges({ order_id: away })).toEqual([])
    })
  },
})
