import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { JOURNEYS, shiprocketMock } from "../helpers/shiprocket-mock"
import { adminHeaders, placeOrder, sellerLogin, setUpShop, shopper, type Who } from "../helpers/shop"
import { SELLER_MODULE } from "../../src/modules/seller"
import { ORDER_CARE_MODULE } from "../../src/modules/order-care"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const BOX = { method: "platform", weight: 900, length: 20, width: 15, height: 8 }
const ENV = { SHIPROCKET_EMAIL: "api@stand-in.local", SHIPROCKET_PASSWORD: "pw", SHIPROCKET_WEBHOOK_TOKEN: "hook-token", SHIPROCKET_CONTACT_EMAIL: "orders@stand-in.local" }

// Booking a courier and following its tracking, against the Shiprocket stand-in (EC-309).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let mock: ReturnType<typeof shiprocketMock>
    let admin: Who
    let kochi: Who
    let blr: Who
    let codes: string[]
    let phone = 9811111100

    const pickupAt = async (address_1: string) => {
      const sellers = getContainer().resolve(SELLER_MODULE) as any
      const [a] = await sellers.listSellerAddresses({ seller_id: shop.sellers.kochi })
      await sellers.updateSellerAddresses({ id: a.id, address_1 })
    }

    beforeEach(async () => {
      stubRazorpay()
      const webhookUrl = `${api.defaults.baseURL}/hooks/v1/delivery-updates/partner-1`
      mock = shiprocketMock({ webhookUrl, webhookToken: ENV.SHIPROCKET_WEBHOOK_TOKEN, email: ENV.SHIPROCKET_EMAIL, password: ENV.SHIPROCKET_PASSWORD })
      Object.assign(process.env, ENV, { SHIPROCKET_BASE_URL: await mock.start() })
      shop = await setUpShop(getContainer(), [["kochi", "Mundu", 1500], ["blr", "Saree", 2000]])
      await pickupAt("12 Market Road")
      admin = await adminHeaders(getContainer())
      kochi = await sellerLogin(getContainer(), shop.sellers.kochi, "anu@kochi.test")
      blr = await sellerLogin(getContainer(), shop.sellers.blr, "ravi@blr.test")
      codes = []
      const notifications = getContainer().resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
    })
    afterEach(async () => {
      jest.restoreAllMocks()
      for (const k of ["SHIPROCKET_BASE_URL", ...Object.keys(ENV)]) delete process.env[k]
      await mock.stop()
    })

    const packed = async (method: "online" | "cod" = "online", box: Row = BOX, pack = true) => {
      const who = await shopper(api, shop.store, codes)(String(++phone))
      const { orderId, group } = await placeOrder(api, getContainer(), shop, ["Mundu"], who, method)
      const id = group.allocations[0].order_id
      await api.post(`/seller/v1/orders/${id}/accept`, {}, kochi)
      if (pack) await api.post(`/seller/v1/orders/${id}/pack`, box, kochi)
      return { who, orderId, id, amount: Number(group.allocations[0].amount) }
    }
    const couriers = (id: string, who: Who = kochi) => api.get(`/seller/v1/orders/${id}/couriers`, who).catch(fail)
    const choose = (id: string, courier_id: string, who: Who = kochi, extra: Row = {}) => api.post(`/seller/v1/orders/${id}/courier`, { provider: "shiprocket", courier_id, ...extra }, who).catch(fail)
    const book = (id: string) => api.post(`/admin/v1/packages/${id}/shipment/booking`, { provider: "shiprocket" }, admin).catch(fail)
    const panel = async (id: string) => (await api.get(`/admin/v1/packages/${id}/shipment`, admin)).data.shipment as Row
    const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean) => {
      let v = await read()
      for (let i = 0; i < 100 && !ok(v); i++) {
        await new Promise((r) => setTimeout(r, 100))
        v = await read()
      }
      return v
    }
    const reaches = async (id: string, status: string) => {
      const p = await until(() => panel(id), (v) => v.status === status)
      expect(p.status).toBe(status)
      return p
    }
    const travel = async (id: string, awb: string, journey: string, end: string) => {
      for (const s of JOURNEYS[journey].scans) expect(await mock.move(awb, s)).toBe(200)
      return reaches(id, end)
    }

    it("lets the seller choose a courier by price, for their own packed box only, and books it once", async () => {
      const { id, who } = await packed()
      const list = (await couriers(id)).data.couriers as Row[]
      // 0.9 kg: two half-kilo slabs. Cheapest first.
      expect(list).toHaveLength(13)
      expect(list[0]).toEqual({ provider: "shiprocket", id: "1", name: "Blue Dart", price: 102, delivery_days: 3, rating: 4.67, by: "air" })
      expect(list.map((c) => c.price)).toEqual([...list.map((c) => c.price)].sort((a, b) => a - b))
      expect((await api.get(`/seller/v1/orders/${id}`, kochi)).data).toMatchObject({ can_choose_courier: true, shipment: null })

      // Another seller, a shopper, signed out, bad input, a courier that isn't on the list.
      expect([(await couriers(id, blr)).status, (await choose(id, "1", blr)).status]).toEqual([404, 404])
      expect([(await couriers(id, who)).status, (await choose(id, "1", who)).status, (await choose(id, "1", { headers: {} })).status]).toEqual([401, 401, 401])
      expect([(await choose(id, "1", kochi, { price: 1 })).status, (await choose(id, "1", kochi, { provider: "manual" })).status]).toEqual([400, 400])
      expect((await choose(id, "99999")).data.message).toMatch(/Choose another/)
      expect(mock.charged()).toBe(0)

      // What the courier service says is for our team; the seller gets words they can use.
      mock.fault.courierRefuses = true
      const refused = await choose(id, "54")
      expect(refused.status).toBe(400)
      expect(refused.data.message).toMatch(/couldn't be booked just now/)
      expect(refused.data.message).not.toMatch(/Shiprocket|BD-003/)
      expect((await book(id)).data.message).toMatch(/Shiprocket said: Error in generating awb/)
      mock.fault.courierRefuses = false

      const r = await choose(id, "54")
      expect(r.status).toBe(200)
      expect(r.data).toMatchObject({ can_choose_courier: false, can_pack: false, shipment: { courier_name: "Ekart Logistics Surface", awb: expect.stringMatching(/^MOCK/), tracking_url: null, pickup_failed: false } })
      expect(mock.charged()).toBe(130)
      expect([(await choose(id, "1")).status, (await couriers(id)).status]).toEqual([400, 400])
      expect((await panel(id)).events[0]).toMatchObject({ event: "pickup_scheduled", actor_type: "seller", note: "Ekart Logistics Surface, ₹130" })
      expect((await api.get(`/seller/v1/orders/${id}/documents`, kochi)).status).toBe(200)
      // The seller can't record the courier's steps.
      expect((await api.post(`/seller/v1/orders/${id}/ship`, { courier_name: "Mine", awb: "ABCD1234" }, kochi).catch(fail)).status).toBe(400)
      await travel(id, r.data.shipment.awb, "delivered", "delivered")

      // A light but large box is priced by its size: 24 litres count as 4.8 kg.
      const large = await packed("online", { ...BOX, length: 40, width: 30, height: 20 })
      expect(((await couriers(large.id)).data.couriers as Row[]).find((c) => c.name === "Blue Dart")).toMatchObject({ price: 510 })

      // Not packed yet: nothing to choose.
      const early = await packed("online", BOX, false)
      expect((await couriers(early.id)).data.message).toMatch(/hasn't packed/)
    })

    it("lists a parcel the courier has a problem with until it moves again", async () => {
      const { id } = await packed()
      const awb = (await choose(id, "1")).data.shipment.awb as string
      const problems = async () => (await api.get("/admin/v1/parcel-problems", admin)).data
      expect((await api.get("/admin/v1/parcel-problems", kochi).catch(fail)).status).toBe(401)
      expect((await api.get("/admin/v1/parcel-problems?limit=500", admin).catch(fail)).status).toBe(400)
      await mock.move(awb, { status: 20 })
      expect(await until(problems, (p) => p.count === 1)).toMatchObject({ count: 1, problems: [{ order_id: id, attention: "pickup_failed", status: "ready_to_ship", awb }] })
      expect((await api.get(`/seller/v1/orders/${id}`, kochi)).data.shipment.pickup_failed).toBe(true)
      await mock.move(awb, { status: 42 })
      await reaches(id, "shipped")
      expect((await problems()).count).toBe(0)
      await mock.move(awb, { status: 17 })
      await mock.move(awb, { status: 23 })
      expect((await until(problems, (p) => p.count === 1)).problems[0]).toMatchObject({ attention: "partly_delivered", status: "out_for_delivery" })
      // An id we don't know changes nothing.
      await mock.move(awb, { status: 71 })
      await new Promise((r) => setTimeout(r, 500))
      expect(await panel(id)).toMatchObject({ status: "out_for_delivery", shipment: { attention: "partly_delivered" } })
    })

    it("books the cheapest courier once, follows it to delivered and ignores repeated, old and forged messages", async () => {
      const { id, who, orderId, amount } = await packed()
      expect(await panel(id)).toMatchObject({ status: "ready_to_ship", book_with: [{ id: "shiprocket", name: "Shiprocket" }], can_cancel_booking: false })
      expect((await api.post(`/admin/v1/packages/${id}/shipment/booking`, { provider: "shiprocket" }, who).catch(fail)).status).toBe(401)
      expect((await api.post(`/admin/v1/packages/${id}/shipment/booking`, { provider: "manual" }, admin).catch(fail)).status).toBe(400)

      expect((await book(id)).status).toBe(200)
      const sent = mock.shipments[0].order
      expect(sent).toMatchObject({ payment_method: "Prepaid", sub_total: amount, weight: 0.9, billing_pincode: "560034", billing_state: "Karnataka", billing_phone: "9800000000", billing_email: "orders@stand-in.local" })
      const booked = await panel(id)
      const awb = booked.shipment.awb as string
      expect(booked).toMatchObject({ status: "ready_to_ship", shipment: { provider: "shiprocket", courier_name: "Blue Dart", shipped_at: null }, book_with: [], can_cancel_booking: true })
      // Booked already: not twice, and the box can't change under it.
      expect((await book(id)).status).toBe(400)
      expect(mock.charged()).toBe(102)
      expect((await api.post(`/seller/v1/orders/${id}/pack`, { ...BOX, weight: 2000 }, kochi).catch(fail)).status).toBe(400)

      // Forged or unknown messages change nothing.
      const hook = "/hooks/v1/delivery-updates/partner-1"
      const forged = { awb, shipment_status_id: 7, date: "2027-01-01 10:00:00", scans: [] }
      expect((await api.post(hook, forged).catch(fail)).status).toBe(401)
      expect((await api.post(hook, forged, { headers: { "x-api-key": "wrong-token" } }).catch(fail)).status).toBe(401)
      expect((await api.post("/hooks/v1/delivery-updates/nobody", forged).catch(fail)).status).toBe(404)
      const key = { headers: { "x-api-key": ENV.SHIPROCKET_WEBHOOK_TOKEN } }
      expect((await api.post(hook, { test: true }, key)).status).toBe(200)
      expect((await api.post(hook, { ...forged, awb: "UNKNOWN1" }, key)).status).toBe(200)
      expect((await panel(id)).status).toBe("ready_to_ship")

      await mock.move(awb, { status: 42 })
      await reaches(id, "shipped")
      const early = JSON.parse(JSON.stringify(mock.message(awb)))
      // Two messages are lost; the next one carries their scans.
      await mock.move(awb, { status: 18 }, false)
      await mock.move(awb, { status: 17 }, false)
      await mock.move(awb, { status: 7 })
      const done = await reaches(id, "delivered")
      expect(done.events.filter((e: Row) => e.actor_type === "provider").map((e: Row) => [e.event, e.raw_code]).reverse()).toEqual([["pickup_scheduled", "3"], ["picked_up", "42"], ["in_transit", "18"], ["out_for_delivery", "17"], ["delivered", "7"]])
      await api.post(hook, mock.message(awb), key)
      await api.post(hook, early, key)
      await new Promise((r) => setTimeout(r, 1000))
      const after = await panel(id)
      expect(after.status).toBe("delivered")
      expect(after.events).toHaveLength(done.events.length)

      // Medusa and the shopper agree.
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["fulfillments.shipped_at", "fulfillments.delivered_at"], filters: { id } })
      expect((data[0] as Row).fulfillments[0]).toMatchObject({ shipped_at: expect.anything(), delivered_at: expect.anything() })
      const p = (await api.get(`/store/v1/orders/${orderId}`, who)).data.order.packages[0]
      expect(p).toMatchObject({ status: "delivered", tracking: { number: awb, courier: "Blue Dart" } })
    })

    it("follows a second try, a refusal back to the seller (refunded), a lost parcel and missing scans", async () => {
      const again = await packed()
      await book(again.id)
      const a = await travel(again.id, (await panel(again.id)).shipment.awb, "second_try", "delivered")
      expect(a.shipment).toMatchObject({ attempts: 1, ndr_reason: "not_home" })

      const refused = await packed()
      await book(refused.id)
      const r = await travel(refused.id, (await panel(refused.id)).shipment.awb, "refused", "rto_delivered")
      expect(r.shipment).toMatchObject({ attempts: 1, ndr_reason: "refused" })
      const refunds = () => (getContainer().resolve(ORDER_CARE_MODULE) as any).listPackageRefunds({ order_id: refused.id }) as Promise<Row[]>
      expect(await until(refunds, (x) => x.length > 0)).toMatchObject([{ kind: "undelivered", breakdown: { case: "refused_prepaid" } }])

      const lost = await packed()
      await book(lost.id)
      await travel(lost.id, (await panel(lost.id)).shipment.awb, "lost", "lost_or_damaged")

      const skipped = await packed()
      await book(skipped.id)
      const s = await travel(skipped.id, (await panel(skipped.id)).shipment.awb, "skipped", "delivered")
      expect(s.shipment.shipped_at).toBeTruthy()
    })

    it("books again after a cancelled courier, and calls the courier off when the package is cancelled", async () => {
      const { id, who, orderId } = await packed("cod")
      await book(id)
      expect(mock.shipments[0].order.payment_method).toBe("COD")
      const first = (await panel(id)).shipment.awb
      await mock.move(first, { status: 8 })
      const off = await until(() => panel(id), (v) => !!v.shipment.booking_cancelled_at)
      expect(off).toMatchObject({ status: "ready_to_ship", book_with: [{ id: "shiprocket" }] })
      expect((await api.get(`/store/v1/orders/${orderId}`, who)).data.order.packages[0].tracking).toBeNull()

      // Our team cancels: the AWB is released and the seller can correct the box.
      mock.shipments[0].awb = null
      expect((await book(id)).status).toBe(200)
      expect((await api.delete(`/admin/v1/packages/${id}/shipment/booking`, admin)).data.shipment).toMatchObject({ status: "ready_to_ship", can_cancel_booking: false })
      expect((await api.post(`/seller/v1/orders/${id}/pack`, { ...BOX, weight: 1200 }, kochi)).status).toBe(200)
      expect((await book(id)).status).toBe(200)
      expect(mock.shipments.at(-1)!.order.weight).toBe(1.2)
      const live = (await panel(id)).shipment
      expect(live).toMatchObject({ booking_cancelled_at: null, package_status: "ready_to_ship" })

      await api.post(`/admin/v1/packages/${id}/cancel`, { reason: "other", note: "test" }, admin)
      await until(async () => mock.shipments.at(-1)!.awb, (v) => v === null)
      expect(mock.shipments.at(-1)!.awb).toBeNull()
      expect((await panel(id)).status).toBe("cancelled")
    })

    it("says why a booking failed, and a retry never pays twice", async () => {
      const own = await packed("online", { ...BOX, method: "self_ship" })
      expect((await book(own.id)).data.message).toMatch(/own courier/)

      const { id } = await packed()
      // Shiprocket wants at least 10 characters.
      await pickupAt("1 Road")
      expect((await book(id)).data.message).toMatch(/pickup address/)
      await pickupAt("12 Market Road")
      mock.fault.noCourier = true
      expect((await book(id)).data.message).toMatch(/No courier goes from 682001 to 560034/)
      mock.fault.noCourier = false
      mock.fault.walletLow = true
      expect((await book(id)).data.message).toMatch(/wallet is too low/)
      mock.fault.walletLow = false
      // The AWB is paid for, then the pickup fails: booking again only asks for the pickup.
      mock.fault.pickupFails = true
      expect((await book(id)).data.message).toMatch(/pickup isn't/)
      expect((await panel(id)).shipment).toBeNull()
      mock.fault.pickupFails = false
      expect((await book(id)).status).toBe(200)
      expect(mock.charged()).toBe(102)
      expect(mock.calls.filter((c) => c.endsWith("/courier/assign/awb"))).toHaveLength(2)

      // Not set up: nothing is offered, and the webhook is closed.
      delete process.env.SHIPROCKET_BASE_URL
      const other = await packed()
      expect((await panel(other.id)).book_with).toEqual([])
      expect((await book(other.id)).status).toBe(400)
    })
  },
})
