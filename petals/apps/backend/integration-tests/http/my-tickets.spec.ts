import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import sharp from "sharp"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import { SUPPORT_MODULE } from "../../src/modules/support"
import { eraseShopperTickets } from "../../src/lib/support"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response
type Row = Record<string, any>

// My tickets (board #186): own tickets only, thread, replies, solve, reopen, escalate.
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
        if (n.template === "shopper-ticket-reply" || n.template === "shopper-grievance-received") sent.push(n)
        return original(n)
      })
    })
    afterEach(() => jest.restoreAllMocks())

    const as = (token: string) => ({ headers: { ...store.headers, authorization: `Bearer ${token}` } })
    async function signUp(phone: string, email?: string) {
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      const v = await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)
      const token = (await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Asha K", adult: true, privacy_consent: true }, store)).data.token as string
      const { data } = await api.get("/store/customers/me", as(token))
      if (email) await getContainer().resolve(Modules.CUSTOMER).updateCustomers(data.customer.id, { email })
      return { who: as(token), customerId: data.customer.id as string }
    }
    const form = (fields: Record<string, string>, photos: Buffer[] = []) => {
      const f = new FormData()
      for (const [k, v] of Object.entries(fields)) f.append(k, v)
      for (const p of photos) f.append("photos", new Blob([new Uint8Array(p)], { type: "image/jpeg" }), "IMG_1.jpg")
      return f
    }
    const fileProblem = async (who: { headers: Record<string, string> }) =>
      (await api.post("/store/v1/tickets", form({ topic: "delivery", description: "My package says delivered but it never came.", reply_via: "sms" }), who)).data.ticket as { id: string; reference: string }
    const waitFor = async (template: string, n = 1) => {
      for (let i = 0; i < 40 && sent.filter((s) => s.template === template).length < n; i++) await new Promise((r) => setTimeout(r, 250))
      return sent.filter((s) => s.template === template)
    }

    it("lists and shows only the shopper's own tickets", async () => {
      const asha = await signUp("9811111111")
      const ravi = await signUp("9822222222")
      const mine = await fileProblem(asha.who)
      const theirs = await fileProblem(ravi.who)
      const list = (await api.get("/store/v1/tickets", asha.who)).data
      expect(list.count).toBe(1)
      expect(list.tickets[0]).toMatchObject({ id: mine.id, reference: mine.reference, status: "new", status_label: "Received", subject: "Delivery" })
      const one = (await api.get(`/store/v1/tickets/${mine.id}`, asha.who)).data.ticket
      expect(one).toMatchObject({ id: mine.id, can_reply: true, can_solve: true, can_escalate: true, messages: [] })
      expect(one).not.toHaveProperty("admin_note")
      expect(one).not.toHaveProperty("contact_phone")
      for (const path of ["", "/solve", "/reopen"]) {
        const r = path ? await api.post(`/store/v1/tickets/${theirs.id}${path}`, {}, asha.who).catch(fail) : await api.get(`/store/v1/tickets/${theirs.id}`, asha.who).catch(fail)
        expect(r.status).toBe(404)
      }
      expect((await api.post(`/store/v1/tickets/${theirs.id}/messages`, form({ body: "Let me in." }), asha.who).catch(fail)).status).toBe(404)
      expect((await api.post(`/store/v1/tickets/${theirs.id}/escalate`, { reason: "Trying someone else's ticket here." }, asha.who).catch(fail)).status).toBe(404)
      expect((await api.get("/store/v1/tickets", store).catch(fail)).status).toBe(401)
      expect((await api.get(`/store/v1/tickets/${mine.id}`, store).catch(fail)).status).toBe(401)
    })

    it("threads replies both ways and emails 'you have a reply' to the confirmed email only, without the text", async () => {
      const asha = await signUp("9833333333", "asha@example.com")
      const t = await fileProblem(asha.who)
      const reply = await api.post(`/admin/v1/tickets/${t.id}/messages`, { body: "Sorry about that. Can you share the AWB on the label?" }, admin)
      expect(reply.data.ticket).toMatchObject({ status: "waiting", messages: [expect.objectContaining({ author_type: "team" })] })
      const [mail] = await waitFor("shopper-ticket-reply")
      expect(mail).toMatchObject({ to: "asha@example.com", data: { reference: t.reference, ticket_id: t.id } })
      expect(JSON.stringify(mail.data)).not.toContain("AWB")
      expect((await api.get(`/store/v1/tickets/${t.id}`, asha.who)).data.ticket.status_label).toBe("Waiting for you")

      const photo = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 10, g: 20, b: 30 } } }).jpeg().toBuffer()
      const mine = (await api.post(`/store/v1/tickets/${t.id}/messages`, form({ body: "Here it is, the label photo." }, [photo]), asha.who)).data.ticket
      expect(mine.status).toBe("acknowledged")
      expect(mine.messages.map((m: Row) => [m.from, m.photos])).toEqual([["team", 0], ["you", 1]])
      const support = getContainer().resolve(SUPPORT_MODULE) as any
      const [att] = await support.listTicketAttachments({ ticket_id: t.id })
      expect(att.message_id).toBe(mine.messages[1].id)
      expect(att.mime_type).toBe("image/webp")

      // No email to a shopper without a confirmed email.
      const ravi = await signUp("9844444444")
      const r = await fileProblem(ravi.who)
      await api.post(`/admin/v1/tickets/${r.id}/messages`, { body: "Looking into it now." }, admin)
      await new Promise((res) => setTimeout(res, 1500))
      expect(sent.filter((s) => s.template === "shopper-ticket-reply")).toHaveLength(1)
      expect((await api.post(`/store/v1/tickets/${t.id}/messages`, form({ body: "x" }), asha.who).catch(fail)).status).toBe(400)
    })

    it("marks as solved, refuses replies then, and reopens only within the window", async () => {
      const asha = await signUp("9855555555")
      const t = await fileProblem(asha.who)
      const solved = (await api.post(`/store/v1/tickets/${t.id}/solve`, {}, asha.who)).data.ticket
      expect(solved).toMatchObject({ status: "resolved", resolved_by: "shopper", can_reply: false, can_reopen: true })
      expect((await api.post(`/store/v1/tickets/${t.id}/solve`, {}, asha.who)).data.ticket.status).toBe("resolved")
      expect((await api.post(`/store/v1/tickets/${t.id}/messages`, form({ body: "One more thing about this." }), asha.who).catch(fail)).data.message).toMatch(/Reopen/)
      expect((await api.post(`/admin/v1/tickets/${t.id}/messages`, { body: "Following up on this one." }, admin).catch(fail)).status).toBe(400)
      const reopened = (await api.post(`/store/v1/tickets/${t.id}/reopen`, {}, asha.who)).data.ticket
      expect(reopened).toMatchObject({ status: "acknowledged", resolved_at: null, can_reply: true })
      const support = getContainer().resolve(SUPPORT_MODULE) as any
      expect((await support.listTickets({ id: t.id }))[0].reopened_count).toBe(1)
      expect((await api.post(`/store/v1/tickets/${t.id}/reopen`, {}, asha.who).catch(fail)).status).toBe(400)

      await api.post(`/store/v1/tickets/${t.id}/solve`, {}, asha.who)
      await support.updateTickets({ id: t.id, resolved_at: new Date(Date.now() - 8 * 86_400_000) })
      const late = await api.post(`/store/v1/tickets/${t.id}/reopen`, {}, asha.who).catch(fail)
      expect(late.status).toBe(400)
      expect(late.data.message).toMatch(/7 days/)
      // Admin moves stay on the allowlist.
      expect((await api.post(`/admin/v1/tickets/${t.id}`, { status: "escalated" }, admin).catch(fail)).status).toBe(400)
    })

    it("escalates a problem to the grievance officer with due dates and an acknowledgement", async () => {
      const asha = await signUp("9866666666", "asha6@example.com")
      const t = await fileProblem(asha.who)
      expect((await api.post(`/store/v1/tickets/${t.id}/escalate`, { reason: "short" }, asha.who).catch(fail)).status).toBe(400)
      const res = await api.post(`/store/v1/tickets/${t.id}/escalate`, { reason: "Three weeks and still no refund for the missing package." }, asha.who)
      expect(res.status).toBe(201)
      const g = res.data.grievance
      expect(g.reference).toMatch(/^GRV-\d{4,}$/)
      expect(new Date(g.resolve_by).getTime() - Date.now()).toBeGreaterThan(27 * 86_400_000)
      expect(res.data.ticket).toMatchObject({ status: "escalated", status_label: "With the grievance officer", escalated_to: { id: g.id, reference: g.reference }, can_reply: false, can_escalate: false })
      const [ack] = await waitFor("shopper-grievance-received")
      expect(ack).toMatchObject({ to: "asha6@example.com", data: expect.objectContaining({ reference: g.reference }) })
      const grievance = (await api.get(`/store/v1/tickets/${g.id}`, asha.who)).data.ticket
      expect(grievance).toMatchObject({ type: "grievance", escalated_from: { id: t.id, reference: t.reference }, can_escalate: false, description: "Three weeks and still no refund for the missing package." })
      expect((await api.get("/store/v1/tickets", asha.who)).data.count).toBe(2)
      expect((await api.post(`/store/v1/tickets/${t.id}/escalate`, { reason: "Again, still nothing has happened here." }, asha.who).catch(fail)).status).toBe(400)
      expect((await api.post(`/store/v1/tickets/${g.id}/escalate`, { reason: "Escalating a grievance should not work." }, asha.who).catch(fail)).status).toBe(400)
      expect((await api.post(`/store/v1/tickets/${t.id}/messages`, form({ body: "Any news on this one?" }), asha.who).catch(fail)).data.message).toMatch(/grievance/)
      const adminView = (await api.get(`/admin/v1/tickets/${t.id}`, admin)).data.ticket
      expect(adminView).toMatchObject({ status: "escalated", escalated_to_id: g.id, resolve_overdue: false })
    })

    it("erases the thread with the account", async () => {
      const asha = await signUp("9877777777")
      const t = await fileProblem(asha.who)
      await api.post(`/admin/v1/tickets/${t.id}/messages`, { body: "Asha, we will call you at home." }, admin)
      await api.post(`/store/v1/tickets/${t.id}/messages`, form({ body: "My flat is 4B, Rose Villa." }), asha.who)
      const data = (await api.get("/store/v1/account/data", asha.who)).data
      expect(data.support_tickets[0].messages.map((m: Row) => m.from)).toEqual(["our team", "you"])
      await eraseShopperTickets(getContainer(), asha.customerId, [])
      const support = getContainer().resolve(SUPPORT_MODULE) as any
      const msgs = await support.listTicketMessages({ ticket_id: t.id })
      expect(msgs.map((m: Row) => m.body)).toEqual(["[Erased at the shopper's request]", "[Erased at the shopper's request]"])
    })
  },
})
