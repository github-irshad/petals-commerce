import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import { SHOPPER_AUTH_MODULE } from "../../src/modules/shopper-auth"
import type ShopperAuthModuleService from "../../src/modules/shopper-auth/service"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let codes: string[]

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({ name: "Selected by Mike" })
      const key = await container.resolve(Modules.API_KEY).createApiKeys({ title: "otp", type: "publishable", created_by: "test" })
      await container.resolve(ContainerRegistrationKeys.LINK).create({ [Modules.API_KEY]: { publishable_key_id: key.id }, [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id } })
      store = { headers: { "x-publishable-api-key": key.token } }
      codes = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
    })
    afterEach(() => jest.restoreAllMocks())

    // Lets the next code be sent straight away (the 30-second resend timer).
    const skipTimer = async (phone: string) => {
      const svc: ShopperAuthModuleService = getContainer().resolve(SHOPPER_AUTH_MODULE)
      const [r] = await svc.listPhoneOtps({ phone })
      await svc.updatePhoneOtps({ id: r.id, last_sent_at: new Date(Date.now() - 60_000) })
    }
    const me = (token: string) => api.get("/store/customers/me", { headers: { ...store.headers, authorization: `Bearer ${token}` } })

    it("signs up a new number, then signs it in again with a new code", async () => {
      const send = await api.post("/store/v1/auth/otp/send", { phone: "98470 12345" }, store)
      expect(send.status).toBe(202)
      expect(send.data.resend_in).toBe(30)
      expect(codes).toHaveLength(1)
      // Asking again inside 30 seconds sends nothing.
      expect((await api.post("/store/v1/auth/otp/send", { phone: "+919847012345" }, store)).data.resend_in).toBeGreaterThan(0)
      expect(codes).toHaveLength(1)

      const v = await api.post("/store/v1/auth/otp/verify", { phone: "9847012345", code: codes[0] }, store)
      expect(v.data.token).toBeUndefined()
      const ticket = v.data.signup_ticket
      expect(ticket).toMatch(/^[A-Za-z0-9_-]{43}$/)
      // The code works once.
      expect((await api.post("/store/v1/auth/otp/verify", { phone: "9847012345", code: codes[0] }, store).catch(fail)).status).toBe(400)

      const bad = (body: object) => api.post("/store/v1/auth/otp/signup", { ticket, full_name: "Anjali Menon", adult: true, privacy_consent: true, ...body }, store).catch(fail)
      expect((await bad({ adult: false })).status).toBe(400)
      expect((await bad({ privacy_consent: undefined })).status).toBe(400)
      expect((await bad({ full_name: "<b>x</b>" })).status).toBe(400)

      const done = await api.post("/store/v1/auth/otp/signup", { ticket, full_name: "Anjali Menon", email: "Anjali@Example.com", adult: true, privacy_consent: true, whatsapp_updates: true }, store)
      expect(done.status).toBe(201)
      const profile = (await me(done.data.token)).data.customer
      expect(profile).toMatchObject({ first_name: "Anjali", last_name: "Menon", phone: "+919847012345", email: null, has_account: true })
      expect(profile.metadata).toMatchObject({ whatsapp_updates: true, email_unconfirmed: "anjali@example.com" })
      // The ticket works once.
      expect((await bad({})).status).toBe(400)

      await skipTimer("+919847012345")
      await api.post("/store/v1/auth/otp/send", { phone: "9847012345" }, store)
      const again = await api.post("/store/v1/auth/otp/verify", { phone: "9847012345", code: codes[1] }, store)
      expect(again.data.signup_ticket).toBeUndefined()
      expect((await me(again.data.token)).data.customer.id).toBe(profile.id)
    })

    it("locks a number for 15 minutes after 3 wrong codes", async () => {
      await api.post("/store/v1/auth/otp/send", { phone: "9876543210" }, store)
      const wrong = codes[0] === "000000" ? "111111" : "000000"
      const verify = (code: string) => api.post("/store/v1/auth/otp/verify", { phone: "9876543210", code }, store).catch(fail)
      expect((await verify(wrong)).data.message).toContain("isn't right")
      expect((await verify(wrong)).status).toBe(400)
      expect((await verify(wrong)).data.message).toContain("15 minutes")
      // Locked: even the right code and a new code are refused.
      expect((await verify(codes[0])).data.message).toContain("Too many wrong codes")
      expect((await verify(codes[0])).status).not.toBe(200)
      await skipTimer("+919876543210")
      expect((await api.post("/store/v1/auth/otp/send", { phone: "9876543210" }, store).catch(fail)).status).toBe(400)
    })

    it("counts parallel guesses, so at most 3 are checked", async () => {
      await api.post("/store/v1/auth/otp/send", { phone: "9123456780" }, store)
      const wrong = codes[0] === "000000" ? "111111" : "000000"
      const results = await Promise.all(Array.from({ length: 8 }, () => api.post("/store/v1/auth/otp/verify", { phone: "9123456780", code: wrong }, store).catch(fail)))
      const checked = results.filter((r) => /isn't right|15 minutes/.test(r.data.message ?? "") && !/Try again in \d+ minutes/.test(r.data.message ?? "")).length
      expect(checked).toBeLessThanOrEqual(3)
      expect((await api.post("/store/v1/auth/otp/verify", { phone: "9123456780", code: codes[0] }, store).catch(fail)).status).toBe(400)
    })

    it("stops code checks for a number after 15 in a day, even the right code (#36)", async () => {
      const svc: ShopperAuthModuleService = getContainer().resolve(SHOPPER_AUTH_MODULE)
      const phone = "+919555512345"
      const verify = (code: string) => api.post("/store/v1/auth/otp/verify", { phone, code }, store).catch(fail)
      // Requests with no live code don't count.
      for (let i = 0; i < 20; i++) expect((await verify("000001")).data.message).not.toContain("today")
      // Five codes, three wrong tries each; the lock and hourly count are cleared between them.
      for (let round = 0; round < 5; round++) {
        const [r] = await svc.listPhoneOtps({ phone })
        if (r) await svc.updatePhoneOtps({ id: r.id, locked_until: null, last_sent_at: new Date(Date.now() - 60_000), window_started_at: null, sends_in_window: 0 })
        await api.post("/store/v1/auth/otp/send", { phone }, store)
        const wrong = codes.at(-1) === "000001" ? "000002" : "000001"
        for (let i = 0; i < 3; i++) expect((await verify(wrong)).data.message).not.toContain("today")
      }
      const [r] = await svc.listPhoneOtps({ phone })
      await svc.updatePhoneOtps({ id: r.id, locked_until: null, last_sent_at: new Date(Date.now() - 60_000), window_started_at: null, sends_in_window: 0 })
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      const right = await verify(codes.at(-1)!)
      expect(right.status).toBe(400)
      expect(right.data.message).toContain("Too many tries for this number today")
    })

    it("sends one code when the same number asks many times at once", async () => {
      await Promise.all(Array.from({ length: 6 }, () => api.post("/store/v1/auth/otp/send", { phone: "9000011111" }, store)))
      expect(codes).toHaveLength(1)
    })

    it("refuses bad numbers and codes", async () => {
      const post = (path: string, body: object) => api.post(path, body, store).catch(fail)
      expect((await post("/store/v1/auth/otp/send", { phone: "12345" })).status).toBe(400)
      expect((await post("/store/v1/auth/otp/send", { phone: "5847012345" })).status).toBe(400)
      expect((await post("/store/v1/auth/otp/send", { phone: "9847012345", extra: 1 })).status).toBe(400)
      expect((await post("/store/v1/auth/otp/verify", { phone: "9847012345", code: "12ab56" })).status).toBe(400)
      expect((await post("/store/v1/auth/otp/verify", { phone: "9811111111", code: "123456" })).data.message).toContain("new code")
      expect((await post("/store/v1/auth/otp/signup", { ticket: "x".repeat(43), full_name: "A B", adult: true, privacy_consent: true })).status).toBe(400)
      // No passwords for shoppers.
      expect((await post("/auth/customer/emailpass/register", { email: "a@b.co", password: "Long-enough-pass-1" })).status).toBe(404)
      expect((await post("/auth/customer/emailpass", { email: "a@b.co", password: "Long-enough-pass-1" })).status).toBe(404)
    })
  },
})
