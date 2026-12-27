import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { creditMissedCancellations } from "../../src/lib/invoicing/issue"
import { encrypt } from "../../src/lib/sensitive-data"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { INVOICING_MODULE } from "../../src/modules/invoicing"
import { SELLER_MODULE } from "../../src/modules/seller"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const url = "/seller/v1/orders"
const BOX = { method: "self_ship", weight: 900, length: 35, width: 25, height: 8 }
const COURIER = { courier_name: "Kochi Couriers", awb: "kc1234" }

// Pack, print the label and invoice, and self-ship with a tracking number (#115, lifecycles §2).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let kochi: Who
    let blr: Who
    let codes: string[]
    let texts: Row[]
    let signUp: (phone: string) => Promise<Who>

    const sellerLogin = async (sellerId: string, email: string): Promise<Who> => {
      const container = getContainer()
      const user = await (container.resolve(SELLER_MODULE) as any).createSellerUsers({ email, phone: "9847012345", seller_id: sellerId, status: "active", email_verified_at: new Date(), role: "owner" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      return { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: SELLER_ACTOR, auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret as string, expiresIn: "1h" })}` } }
    }
    const invoicing = () => getContainer().resolve(INVOICING_MODULE) as any
    const order = async (phone: string, method: "online" | "cod" = "online") => {
      const who = await signUp(phone)
      const { orderId, group } = await placeOrder(api, getContainer(), shop, ["Mundu"], who, method)
      return { who, checkout: orderId, id: group.allocations.find((a) => a.seller_id === shop.sellers.kochi)!.order_id }
    }
    const post = (path: string, body: Row, who: Who = kochi) => api.post(`${url}/${path}`, body, who).catch(fail)
    const tabs = async () => (await api.get(url, kochi)).data.counts

    beforeEach(async () => {
      stubRazorpay()
      shop = await setUpShop(getContainer(), [["blr", "Saree", 2000], ["kochi", "Mundu", 1500, { hs_code: "6211" }]])
      await (getContainer().resolve(SELLER_MODULE) as any).updateSellers({ id: shop.sellers.kochi, legal_name: "Kochi Craft LLP", gstin_encrypted: encrypt("32AAACK1234C1Z2") })
      kochi = await sellerLogin(shop.sellers.kochi, "anu@kochi.test")
      blr = await sellerLogin(shop.sellers.blr, "ravi@blr.test")
      codes = []
      texts = []
      const notifications = getContainer().resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        if (n.template === "order-shipped" && n.data?.text) texts.push(n)
        return original(n)
      })
      signUp = shopper(api, shop.store, codes)
    })
    afterEach(() => jest.restoreAllMocks())

    it("packs, prints and self-ships an order; only its own seller, one step at a time", async () => {
      const { id, who } = await order("9811111111")

      // Accept first; the address stays hidden until it is packed.
      expect((await post(`${id}/pack`, BOX)).status).toBe(400)
      await api.post(`${url}/${id}/accept`, {}, kochi)
      const before = (await api.get(`${url}/${id}`, kochi)).data
      expect(before).toMatchObject({ can_pack: true, can_ship: false, can_self_ship: true, packing: null, ship_to: null, volumetric_divisor: 5000, suggested: { weight: 400, length: null } })
      expect(before.earnings).toMatchObject({ sale_price: 1500, commission: 225, fixed_fee: 20, fee_gst: 44.1, you_get: 1210.9 })
      // Every line adds up (#120); shipping it themselves adds the delivery charge the shopper paid.
      const e = before.earnings
      expect(e.items).toEqual([{ title: "Mundu", quantity: 1, total: 1500, percent: 15, commission: 225 }])
      expect(e.delivery_charge).toBeGreaterThan(0)
      expect(e.tcs).toBeCloseTo(e.taxable_value * 0.005, 2)
      expect(e.net.platform).toBeCloseTo(1210.9 - e.tcs, 2)
      expect(e.net.self_ship).toBeCloseTo(1210.9 - e.tcs + e.delivery_charge, 2)
      expect(JSON.stringify(before)).not.toMatch(/Church|9800000000|asha@example/)
      expect((await api.get(`${url}/${id}/documents`, kochi).catch(fail)).status).toBe(400)
      expect((await post(`${id}/ship`, COURIER)).status).toBe(400)

      // Someone else's order, a shopper, signed out, bad input.
      for (const [move, body] of [["pack", BOX], ["ship", COURIER]] as const) {
        expect((await post(`${id}/${move}`, body, blr)).status).toBe(404)
        expect((await post(`${id}/${move}`, body, who)).status).toBe(401)
        expect((await post(`${id}/${move}`, body, { headers: {} })).status).toBe(401)
        expect((await post(`${id}/${move}`, { ...body, seller_id: "x" })).status).toBe(400)
      }
      expect((await api.get(`${url}/${id}`, blr).catch(fail)).status).toBe(404)
      expect((await post(`${id}/pack`, { ...BOX, weight: 0 })).status).toBe(400)

      // Packed for our courier, then changed to self-ship: still one fulfilment.
      const packed = await post(`${id}/pack`, { ...BOX, method: "platform" })
      expect(packed.status).toBe(200)
      expect(packed.data).toMatchObject({ order: { status: "packed", label: "Ready for pickup" }, packing: { method: "platform", chargeable_weight: 1400 }, can_ship: false })
      expect(await tabs()).toMatchObject({ to_pack: 0, ready_to_ship: 1 })
      expect((await post(`${id}/ship`, COURIER)).data.message).toMatch(/our courier/)
      const changed = await post(`${id}/pack`, BOX)
      expect(changed.data).toMatchObject({ packing: { method: "self_ship", packed_at: packed.data.packing.packed_at }, can_ship: true })
      expect(changed.data.ship_to).toEqual({ name: "Asha K", company: null, address_1: "2 Church St", address_2: null, city: "Bengaluru", state: "KA", postal_code: "560034", phone: "+919800000000" })
      const { data: rows } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "fulfillments.id"], filters: { id } })
      expect((rows[0] as Row).fulfillments).toHaveLength(1)

      // One PDF with the label and the invoice, which is issued once.
      for (let i = 0; i < 2; i++) {
        const pdf = await api.get(`${url}/${id}/documents`, { ...kochi, responseType: "arraybuffer" })
        expect(pdf.headers["content-type"]).toBe("application/pdf")
        expect(pdf.headers["cache-control"]).toMatch(/no-store/)
        const text = Buffer.from(pdf.data).toString("latin1")
        expect(text.slice(0, 5)).toBe("%PDF-")
        expect(text.match(/\/Type \/Page\b(?!s)/g)!.length).toBeGreaterThanOrEqual(2)
      }
      const issued = await invoicing().listInvoices({ order_id: id })
      expect(issued).toHaveLength(1)
      // TCS is on exactly what the seller's GST invoice says.
      expect(Number(issued[0].taxable_value)).toBeCloseTo(e.taxable_value, 2)
      expect((await api.get(`${url}/${id}/documents`, blr).catch(fail)).status).toBe(404)

      // No tracking number, no shipping.
      expect((await post(`${id}/ship`, { courier_name: "Kochi Couriers" })).status).toBe(400)
      expect((await post(`${id}/ship`, { ...COURIER, tracking_url: "https://delhivery.com@evil.example/x" })).status).toBe(400)
      const shipped = await post(`${id}/ship`, { ...COURIER, courier_name: "evil.example", tracking_url: "https://evil.example/pay" })
      expect(shipped.status).toBe(200)
      expect(shipped.data).toMatchObject({ order: { status: "shipped", label: "In transit" }, shipment: { courier_name: "evil.example", awb: "KC1234", tracking_url: "https://evil.example/pay" }, can_pack: false, can_ship: false })
      expect((await post(`${id}/ship`, COURIER)).status).toBe(400)
      expect((await post(`${id}/pack`, BOX)).status).toBe(400)
      // The message in our name links to our own order page, never to what the seller typed.
      for (let i = 0; i < 60 && !texts.length; i++) await new Promise((r) => setTimeout(r, 250))
      expect(texts[0].data.text).toMatch(/has shipped\. Track it: http:\/\/localhost:8000\//)
      expect(JSON.stringify(texts)).not.toMatch(/evil/)

      // Our team moves the later steps, and sees the box; then the address is hidden again.
      const admin = await adminHeaders(getContainer())
      const panel = (await api.get(`/admin/v1/packages/${id}/shipment`, admin)).data.shipment
      expect(panel).toMatchObject({ packing: { method: "self_ship", weight_g: 900, chargeable_g: 1400 }, shipment: { provider: "self_ship" } })
      for (const step of ["out_for_delivery", "delivered"]) await api.post(`/admin/v1/packages/${id}/shipment/events`, { step }, admin)
      const after = (await api.get(`${url}/${id}`, kochi)).data
      expect(after).toMatchObject({ order: { status: "delivered" }, ship_to: null })
      expect((await api.get(`${url}/${id}/documents`, kochi).catch(fail)).status).toBe(400)
    })

    it("sends cash on delivery with our courier, and prints only a label without a GSTIN", async () => {
      await (getContainer().resolve(SELLER_MODULE) as any).updateSellers({ id: shop.sellers.kochi, gstin_encrypted: null })
      const { id } = await order("9822222222", "cod")
      await api.post(`${url}/${id}/accept`, {}, kochi)
      expect((await api.get(`${url}/${id}`, kochi)).data.can_self_ship).toBe(false)
      const refused = await post(`${id}/pack`, BOX)
      expect(refused.status).toBe(400)
      expect(refused.data.message).toMatch(/Cash on delivery/)
      // Too big for our courier: 200 × 200 × 200 cm.
      expect((await post(`${id}/pack`, { ...BOX, method: "platform", length: 200, width: 200, height: 200 })).data.message).toMatch(/our courier takes up to/)
      expect((await tabs()).to_pack).toBe(1)
      expect((await post(`${id}/pack`, { ...BOX, method: "platform" })).data).toMatchObject({ has_gstin: false, order: { status: "packed" } })
      const pdf = await api.get(`${url}/${id}/documents`, { ...kochi, responseType: "arraybuffer" })
      expect(Buffer.from(pdf.data).toString("latin1").match(/\/Type \/Page\b(?!s)/g)).toHaveLength(1)
      expect(await invoicing().listInvoices({ order_id: id })).toHaveLength(0)
    })

    it("holds a packed order while the shopper asks to cancel, then credits the printed invoice", async () => {
      const { id, who, checkout } = await order("9833333333")
      await api.post(`${url}/${id}/accept`, {}, kochi)
      await post(`${id}/pack`, BOX)
      await api.get(`${url}/${id}/documents`, kochi)
      const [invoice] = await invoicing().listInvoices({ order_id: id })
      await api.post(`/store/v1/orders/${checkout}/packages/${id}/cancel`, { reason: "changed_mind" }, who)
      expect((await api.get(`${url}/${id}`, kochi)).data).toMatchObject({ cancel_requested: true, can_ship: false })
      expect((await post(`${id}/ship`, COURIER)).data.message).toMatch(/asked to cancel/)

      const admin = await adminHeaders(getContainer())
      const [request] = (await api.get(`/admin/v1/package-cancellations?order_id=${id}`, admin)).data.cancellations
      await api.post(`/admin/v1/package-cancellations/${request.id}`, { decision: "approve" }, admin)
      const notes = await invoicing().listCreditNotes({ invoice_id: invoice.id })
      expect(notes).toHaveLength(1)
      expect(notes[0]).toMatchObject({ source_id: request.id, reason: "Order cancelled before dispatch" })
      expect(Number(notes[0].total)).toBe(Number(invoice.total))
      // The safety net finds nothing left to do.
      expect(await creditMissedCancellations(getContainer())).toEqual({ credited: 0, failed: 0 })
      expect((await post(`${id}/pack`, BOX)).status).toBe(400)
      expect((await api.get(`${url}/${id}`, kochi)).data).toMatchObject({ ship_to: null, can_pack: false })
    })

    it("credits a cancelled package's invoice later when the cancellation's own try failed", async () => {
      const { id } = await order("9844444444")
      await api.post(`${url}/${id}/accept`, {}, kochi)
      await post(`${id}/pack`, BOX)
      await api.get(`${url}/${id}/documents`, kochi)
      const spy = jest.spyOn(invoicing().constructor.prototype, "issueDocument").mockRejectedValueOnce(new Error("down"))
      await api.post(`/admin/v1/packages/${id}/cancel`, { reason: "shopper_asked" }, await adminHeaders(getContainer()))
      spy.mockRestore()
      const [invoice] = await invoicing().listInvoices({ order_id: id })
      expect(await invoicing().listCreditNotes({ invoice_id: invoice.id })).toHaveLength(0)
      expect(await creditMissedCancellations(getContainer())).toEqual({ credited: 1, failed: 0 })
      expect(await invoicing().listCreditNotes({ invoice_id: invoice.id })).toHaveLength(1)
    })
  },
})
