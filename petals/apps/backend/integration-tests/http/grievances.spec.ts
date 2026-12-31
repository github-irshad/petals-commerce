import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"
import { SUPPORT_MODULE } from "../../src/modules/support"
import { acknowledgeGrievance } from "../../src/lib/notifications/support"
import { eraseShopperTickets } from "../../src/lib/support"
import { getPrivateStorage } from "../../src/lib/private-storage"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response
type Row = Record<string, any>

// Grievance form and auto-acknowledgement (board #47).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let codes: string[]
    let sent: Row[]

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: keys } = await query.graph({ entity: "api_key", fields: ["token", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
      const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
      store = { headers: { "x-publishable-api-key": sbmKey.token } }
      const user = await container.resolve(Modules.USER).createUsers({ email: "ops@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "ops@test.local" }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      admin = { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })}` } }

      codes = []
      sent = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        if (n.template === "shopper-grievance-received") sent.push(n)
        return original(n)
      })
    })
    afterEach(() => jest.restoreAllMocks())

    const as = (token: string) => ({ headers: { ...store.headers, authorization: `Bearer ${token}` } })
    async function signUp(phone: string) {
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      const v = await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)
      const token = (await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Asha K", adult: true, privacy_consent: true }, store)).data.token as string
      const { data } = await api.get("/store/customers/me", as(token))
      return { who: as(token), customerId: data.customer.id as string }
    }
    // An order group as checkout would leave it (the grievance only checks the group's owner).
    async function orderFor(customerId: string | null) {
      const groups = getContainer().resolve(ORDER_GROUP_MODULE) as any
      const id = `order_${Math.random().toString(36).slice(2, 12).toUpperCase()}`
      const g = await groups.createOrderGroups({ customer_id: customerId, cart_id: `cart_${id}`, checkout_order_id: id, currency_code: "inr", total: 1000 })
      return { id, display_id: g.display_id as number }
    }
    const waitForMail = async () => {
      for (let i = 0; i < 40 && !sent.length; i++) await new Promise((r) => setTimeout(r, 250))
      return sent
    }
    const valid = { name: "Ravi Menon", email: "Ravi@Example.com", description: "My refund for the cancelled saree hasn't arrived after two weeks." }

    it("takes a guest's grievance, gives a GRV reference with due dates and acknowledges it by email at once", async () => {
      const before = Date.now()
      const res = await api.post("/store/v1/grievances", { ...valid, phone: "+91 98111 11111" }, store)
      expect(res.status).toBe(201)
      const g = res.data.grievance
      expect(g.reference).toMatch(/^GRV-\d{4,}$/)
      // The guest's copy, as recorded (EC-283). There is no id, so nothing can be looked up with it.
      expect(g.copy).toEqual({ filed_at: expect.any(String), name: valid.name, email: "ravi@example.com", phone: "9811111111", order_number: null, description: valid.description })
      expect(Math.abs(new Date(g.copy.filed_at).getTime() - before)).toBeLessThan(60_000)
      expect(g.id).toBeUndefined()
      const ackBy = new Date(g.acknowledge_by).getTime()
      expect(ackBy - before).toBeGreaterThanOrEqual(48 * 3600_000 - 5000)
      expect(ackBy - before).toBeLessThanOrEqual(48 * 3600_000 + 60_000)
      const days = (new Date(g.resolve_by).getTime() - before) / 86_400_000
      expect(days).toBeGreaterThanOrEqual(28)
      expect(days).toBeLessThanOrEqual(31.1)

      const [mail] = await waitForMail()
      expect(mail).toMatchObject({ to: "ravi@example.com", channel: "email", template: "shopper-grievance-received" })
      expect(mail.data.reference).toBe(g.reference)
      expect(mail.data.officer_name).toBe("Grievance Officer (placeholder)")
      // Nothing the sender typed goes into the email.
      expect(JSON.stringify(mail.data)).not.toMatch(/Ravi|refund for the cancelled/)

      const support = getContainer().resolve(SUPPORT_MODULE) as any
      let [t] = await support.listTickets({ contact_email: "ravi@example.com" })
      for (let i = 0; i < 20 && !t.ack_sent_at; i++) {
        await new Promise((r) => setTimeout(r, 250))
        ;[t] = await support.listTickets({ contact_email: "ravi@example.com" })
      }
      expect(t).toMatchObject({ type: "grievance", status: "acknowledged", customer_id: null, contact_phone: "9811111111", order_id: null })
      expect(t.acknowledged_at).toBeTruthy()
      // A redelivered event sends nothing new.
      expect(await acknowledgeGrievance(getContainer(), t.id)).toMatchObject({ sent: false, reason: "already_sent" })
      expect(sent).toHaveLength(1)
    })

    it("refuses bad grievances", async () => {
      const post = (body: object, opts = store) => api.post("/store/v1/grievances", body, opts).catch(fail)
      expect((await post({ ...valid, description: "Too short" })).status).toBe(400)
      expect((await post({ ...valid, email: "nope" })).status).toBe(400)
      expect((await post({ ...valid, name: "Visit https://spam.example" })).status).toBe(400)
      expect((await post({ ...valid, phone: "12345" })).status).toBe(400)
      expect((await post({ ...valid, status: "resolved" })).status).toBe(400)
      expect((await post(valid, { headers: {} })).status).toBe(400)
      // An order can only be linked by its signed-in owner.
      const o = await orderFor(null)
      expect((await post({ ...valid, order_id: o.id })).status).toBe(400)
      expect(sent).toEqual([])
    })

    it("links the signed-in shopper's own order, never someone else's", async () => {
      const asha = await signUp("9822222222")
      const mine = await orderFor(asha.customerId)
      const other = await signUp("9833333333")
      const theirs = await orderFor(other.customerId)

      const notMine = await api.post("/store/v1/grievances", { ...valid, order_id: theirs.id }, asha.who).catch(fail)
      expect(notMine.status).toBe(404)
      const ok = await api.post("/store/v1/grievances", { ...valid, email: "asha@example.com", order_id: mine.id }, asha.who)
      expect(ok.status).toBe(201)
      const support = getContainer().resolve(SUPPORT_MODULE) as any
      const [t] = await support.listTickets({ contact_email: "asha@example.com" })
      expect(ok.data.grievance.copy).toMatchObject({ email: "asha@example.com", phone: null, order_number: t.order_number, description: valid.description })
      // The same text stays readable in My tickets.
      expect((await api.get(`/store/v1/tickets/${ok.data.grievance.id}`, asha.who)).data.ticket.description).toBe(valid.description)
      expect(t).toMatchObject({ customer_id: asha.customerId, order_id: mine.id, order_number: `SBM-${1000 + mine.display_id}` })

      // In the shopper's data download.
      const data = (await api.get("/store/v1/account/data", asha.who)).data
      expect(data.support_tickets).toEqual([expect.objectContaining({ reference: ok.data.grievance.reference, type: "grievance", order_number: t.order_number })])
    })

    it("erases a shopper's tickets safely: a photo record goes only with its file, and a failed delete can be retried", async () => {
      const support = getContainer().resolve(SUPPORT_MODULE) as any
      const storage = getPrivateStorage()
      const t = await support.createTickets({ type: "problem", sales_channel_id: "sc_x", customer_id: "cus_ERASE", contact_name: "Asha", contact_phone: "9811111111", description: "Something personal about my order.", acknowledge_by: new Date(), resolve_by: new Date() })
      const keys = [`support/${t.id}/a.webp.enc`, `support/${t.id}/b.webp.enc`]
      for (const k of keys) await storage.put(k, Buffer.from("x"), "application/octet-stream")
      await support.createTicketAttachments(keys.map((k) => ({ ticket_id: t.id, file_key: k, mime_type: "image/webp", size_bytes: 1, sha256: "0" })))

      const flaky = { ...storage, put: storage.put.bind(storage), get: storage.get.bind(storage), delete: async (k: string) => (k === keys[1] ? Promise.reject(new Error("timeout")) : storage.delete(k)) }
      await expect(eraseShopperTickets(getContainer(), "cus_ERASE", [], flaky)).rejects.toThrow(/couldn't be deleted/)
      let left = await support.listTicketAttachments({ ticket_id: t.id })
      expect(left.map((a: Row) => a.file_key)).toEqual([keys[1]])
      let [row] = await support.listTickets({ id: t.id })
      expect(row).toMatchObject({ customer_id: "cus_ERASE", contact_name: "Asha" })

      // The retry finishes the job.
      expect(await eraseShopperTickets(getContainer(), "cus_ERASE", [])).toBe(1)
      left = await support.listTicketAttachments({ ticket_id: t.id })
      expect(left).toEqual([])
      await expect(storage.get(keys[1])).rejects.toThrow()
      ;[row] = await support.listTickets({ id: t.id })
      expect(row).toMatchObject({ customer_id: null, contact_name: null, contact_phone: null, description: "[Erased at the shopper's request]", type: "problem" })
    })

    it("lists grievances in admin with due dates and moves them new → acknowledged → resolved with a note", async () => {
      const support = getContainer().resolve(SUPPORT_MODULE) as any
      const created = (await api.post("/store/v1/grievances", valid, store)).data.grievance
      await waitForMail()
      // An old one past both due dates, never acknowledged (e.g. the email failed).
      const old = new Date(Date.now() - 40 * 86_400_000)
      await support.createTickets({ type: "grievance", sales_channel_id: "sc_x", contact_email: "old@example.com", description: "An old complaint that was missed entirely.", acknowledge_by: new Date(old.getTime() + 48 * 3600_000), resolve_by: new Date(old.getTime() + 30 * 86_400_000) })

      const list = (await api.get("/admin/v1/tickets?type=grievance", admin)).data
      expect(list.count).toBe(2)
      const late = list.tickets.find((t: Row) => t.contact_email === "old@example.com")
      expect(late).toMatchObject({ status: "new", acknowledge_overdue: true, resolve_overdue: true })
      const fresh = list.tickets.find((t: Row) => t.reference === created.reference)
      expect(fresh).toMatchObject({ acknowledge_overdue: false, resolve_overdue: false })
      expect((await api.get("/admin/v1/tickets?overdue=true", admin)).data.tickets.map((t: Row) => t.id)).toEqual([late.id])

      const move = (id: string, body: object) => api.post(`/admin/v1/tickets/${id}`, body, admin).catch(fail)
      expect((await move(late.id, { status: "resolved" })).status).toBe(400)
      expect((await move(late.id, { status: "acknowledged", admin_note: "Called the shopper." })).data.ticket).toMatchObject({ status: "acknowledged", admin_note: "Called the shopper.", acknowledge_overdue: false })
      const done = (await move(late.id, { status: "resolved", resolution_note: "Refund of the cancelled saree sent on 20 Dec." })).data.ticket
      expect(done).toMatchObject({ status: "resolved", resolution_note: "Refund of the cancelled saree sent on 20 Dec.", resolve_overdue: false })
      expect(done.resolved_at).toBeTruthy()
      expect((await move(late.id, { status: "acknowledged" })).status).toBe(400)
      expect((await move(late.id, { resolution_note: "Changed later." })).status).toBe(400)
      expect((await move(late.id, { status: "closed" })).status).toBe(400)
      expect((await api.get("/admin/v1/tickets/tkt_NOPE", admin).catch(fail)).status).toBe(404)
      expect((await api.get("/admin/v1/tickets", store).catch(fail)).status).toBe(401)
    })
  },
})
