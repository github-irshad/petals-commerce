import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, deliver, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { SHOPPER_MESSAGES_MODULE } from "../../src/modules/shopper-messages"
import { sendOrderMessage } from "../../src/lib/messages/order-messages"
import { eraseShopperMessages } from "../../src/lib/messages/privacy"

jest.setTimeout(5 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response
const COURIER = { courier_name: "Delhivery", awb: "dl1234567", tracking_url: "https://track.example.com/DL1234567" }

// SMS / WhatsApp order updates and message preferences (board #92).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let codes: string[]
    let texts: Row[]
    let failWhatsApp: boolean
    let signUp: (phone: string) => Promise<Who>
    let admin: Who

    beforeEach(async () => {
      stubRazorpay()
      const container = getContainer()
      shop = await setUpShop(container, [["blr", "Saree", 2000], ["kochi", "Mundu", 1500]])
      codes = []
      texts = []
      failWhatsApp = false
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        if (n.channel === "whatsapp" || n.channel === "sms") {
          if (n.channel === "whatsapp" && failWhatsApp) throw Object.assign(new Error("provider down for +919811111111"), { code: "EPROVIDER" })
          texts.push(n)
        }
        return original(n)
      })
      signUp = shopper(api, shop.store, codes)
      admin = await adminHeaders(container)
    })
    afterEach(() => jest.restoreAllMocks())

    const logs = (customerId?: string) => (getContainer().resolve(SHOPPER_MESSAGES_MODULE) as any).listMessageLogs(customerId ? { customer_id: customerId } : {})
    const waitFor = async (template: string, n = 1) => {
      for (let i = 0; i < 60 && texts.filter((t) => t.template === template).length < n; i++) await new Promise((r) => setTimeout(r, 250))
      return texts.filter((t) => t.template === template)
    }
    const me = async (who: Who) => (await api.get("/store/customers/me", who)).data.customer as Row

    it("texts the order confirmation on WhatsApp once, short and with the order link", async () => {
      const asha = await signUp("9811111111")
      // Sign-up left "order updates on WhatsApp too" unticked (SMS); the shopper switches to WhatsApp.
      await api.post("/store/v1/account/messages", { order_updates_channel: "whatsapp" }, asha)
      const { orderId } = await placeOrder(api, getContainer(), shop, ["Saree"], asha)
      const [msg] = await waitFor("order-placed")
      expect(msg).toMatchObject({ to: "+919811111111", channel: "whatsapp" })
      expect(msg.data.text).toMatch(/^Selected by Mike: order #SBM-\d{4,} is confirmed\. Track it here: http:\/\/localhost:8000\/in\/account\/orders\/details\/order_/)
      expect(msg.data.text).toContain(orderId)
      expect(msg.data.text.length).toBeLessThanOrEqual(160)
      expect(msg.data.text).not.toMatch(/Church|2,000|Saree/)
      // Redelivered: nothing new.
      expect(await sendOrderMessage(getContainer(), "order-placed", { checkout_order_id: orderId }, `order-placed:${orderId}`)).toEqual({ status: "duplicate" })
      const rows = await logs((await me(asha)).id)
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ template: "order-placed", channel: "whatsapp", status: "sent", to_last4: "1111", fell_back: false })
      expect(JSON.stringify(rows[0])).not.toContain("9811111111")
    })

    it("falls back to SMS when WhatsApp fails, and follows the shopper's SMS choice", async () => {
      const asha = await signUp("9822222222")
      await api.post("/store/v1/account/messages", { order_updates_channel: "whatsapp" }, asha)
      failWhatsApp = true
      await placeOrder(api, getContainer(), shop, ["Saree"], asha)
      const [sms] = await waitFor("order-placed")
      expect(sms.channel).toBe("sms")
      const customerId = (await me(asha)).id
      let [row] = await logs(customerId)
      for (let i = 0; i < 20 && row.status === "sending"; i++) [row] = (await new Promise((r) => setTimeout(r, 200)), await logs(customerId))
      expect(row).toMatchObject({ status: "sent", channel: "sms", fell_back: true })

      failWhatsApp = false
      await api.post("/store/v1/account/messages", { order_updates_channel: "sms" }, asha)
      texts = []
      await placeOrder(api, getContainer(), shop, ["Mundu"], asha)
      const [second] = await waitFor("order-placed")
      expect(second.channel).toBe("sms")
    })

    it("texts each delivery step with the courier, tracking link and the reason in plain words", async () => {
      const asha = await signUp("9833333333")
      const { group } = await placeOrder(api, getContainer(), shop, ["Saree"], asha)
      const pkg = group.allocations[0].order_id
      await waitFor("order-placed")
      const step = (body: Row) => api.post(`/admin/v1/packages/${pkg}/shipment/events`, body, admin)
      await api.post(`/admin/v1/packages/${pkg}/shipment`, COURIER, admin)
      const [shipped] = await waitFor("order-shipped")
      expect(shipped.data.text).toMatch(/has shipped with Delhivery\. Track it: https:\/\/track\.example\.com\/DL1234567$/)
      await step({ step: "out_for_delivery" })
      expect((await waitFor("order-out-for-delivery"))[0].data.text).toContain("out for delivery today")
      await step({ step: "delivery_attempted", ndr_reason: "not_home" })
      const [failed] = await waitFor("order-delivery-failed")
      expect(failed.data.text).toContain("no one was home")
      expect(failed.data.text).not.toContain("Shopper not at home")
      await step({ step: "out_for_delivery" })
      await waitFor("order-out-for-delivery", 2)
      await step({ step: "delivered" })
      expect(await waitFor("order-delivered")).toHaveLength(1)
      for (const t of texts) expect(t.data.text.length).toBeLessThanOrEqual(200)
    })

    it("texts return steps", async () => {
      const container = getContainer()
      const asha = await signUp("9844444444")
      const { orderId, group } = await placeOrder(api, container, shop, ["Saree"], asha)
      const pkg = group.allocations[0].order_id
      await deliver(container, pkg)
      const { data: rows } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["items.id"], filters: { id: pkg } })
      const line = (rows[0] as Row).items[0].id
      const { data: created } = await api.post(`/store/v1/orders/${orderId}/packages/${pkg}/returns`, { items: [{ line_item_id: line, quantity: 1, reason: "too_small" }], pickup: { type: "delivery" } }, asha)
      const first = await waitFor(created.return.status === "approved" ? "return-approved" : "return-requested")
      expect(first).toHaveLength(1)
      await api.post(`/admin/v1/returns/${created.return.id}/status`, { to: "pickup_scheduled" }, admin)
      expect((await waitFor("return-pickup-scheduled"))[0].data.text).toContain("Return pickup booked")
    })

    it("keeps message choices server-side with consent times, and shows admins a log without the text", async () => {
      const asha = await signUp("9855555555")
      const get = async () => (await api.get("/store/v1/account/messages", asha)).data.message_preferences
      // Sign-up left "order updates on WhatsApp too" unticked, so SMS comes first.
      expect(await get()).toEqual({ order_updates: { on: true, channel: "sms" }, picks: { on: false, consent_at: null }, offers: { on: false, consent_at: null } })
      const on = (await api.post("/store/v1/account/messages", { picks: true, order_updates_channel: "whatsapp" }, asha)).data.message_preferences
      expect(on).toMatchObject({ order_updates: { channel: "whatsapp" }, picks: { on: true }, offers: { on: false } })
      expect(on.picks.consent_at).toBeTruthy()
      const off = (await api.post("/store/v1/account/messages", { picks: false }, asha)).data.message_preferences
      expect(off.picks).toEqual({ on: false, consent_at: null })
      const svc = getContainer().resolve(SHOPPER_MESSAGES_MODULE) as any
      const customer = await me(asha)
      const [pref] = await svc.listMessagePreferences({ customer_id: customer.id })
      expect(pref.picks_withdrawn_at).toBeTruthy()
      expect(pref.picks_consent_at).toBeTruthy()
      for (const bad of [{ order_updates: false }, { order_updates_channel: "email" }, {}, { picks: "yes" }]) {
        expect((await api.post("/store/v1/account/messages", bad, asha).catch(fail)).status).toBe(400)
      }
      expect((await api.get("/store/v1/account/messages", shop.store).catch(fail)).status).toBe(401)
      // The old profile route writes here too, never to customer metadata.
      await api.post("/store/v1/account/profile", { message_prefs: { offers: true } }, asha)
      expect((await get()).offers.on).toBe(true)
      expect((await me(asha)).metadata?.message_prefs).toBeUndefined()

      await placeOrder(api, getContainer(), shop, ["Saree"], asha)
      await waitFor("order-placed")
      const log = (await api.get(`/admin/v1/customers/${customer.id}/messages`, admin)).data
      expect(log.count).toBe(1)
      expect(log.messages[0]).toMatchObject({ template: "order-placed", channel: "whatsapp", status: "sent", to_last4: "5555" })
      expect(log.messages[0]).not.toHaveProperty("text")
      expect((await api.get(`/admin/v1/customers/${customer.id}/messages`, asha).catch(fail)).status).toBe(401)

      // In the data download; gone with the account (and safe to run again).
      const data = (await api.get("/store/v1/account/data", asha)).data
      expect(data.messages.preferences).toMatchObject({ order_updates_channel: "whatsapp", offers: { on: true } })
      expect(data.messages.sent).toEqual([expect.objectContaining({ template: "order-placed", to_last4: "5555" })])
      expect(await eraseShopperMessages(getContainer(), customer.id)).toEqual({ preferences: 1, messages: 1 })
      expect(await eraseShopperMessages(getContainer(), customer.id)).toEqual({ preferences: 0, messages: 0 })
      expect(await svc.listMessagePreferences({ customer_id: customer.id }, { withDeleted: true })).toEqual([])
    })
  },
})
