import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import { SHOPPER_AUTH_MODULE } from "../../src/modules/shopper-auth"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

// Shopper email verification (board #34).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let codes: string[]
    let emailCodes: { to: string; code: string }[]

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({ name: "Selected by Mike" })
      const key = await container.resolve(Modules.API_KEY).createApiKeys({ title: "email", type: "publishable", created_by: "test" })
      await container.resolve(ContainerRegistrationKeys.LINK).create({ [Modules.API_KEY]: { publishable_key_id: key.id }, [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id } })
      store = { headers: { "x-publishable-api-key": key.token } }
      codes = []
      emailCodes = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        if (n.template === "shopper-email-code") emailCodes.push({ to: n.to, code: n.data.code })
        return original(n)
      })
    })
    afterEach(() => jest.restoreAllMocks())

    const as = (token: string) => ({ headers: { ...store.headers, authorization: `Bearer ${token}` } })
    const me = async (token: string) => (await api.get("/store/customers/me", as(token))).data.customer
    async function signUp(phone: string) {
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      const v = await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)
      return (await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Email Tester", adult: true, privacy_consent: true }, store)).data.token as string
    }
    // Lets the next email code be sent straight away (the one-minute timer).
    const skipEmailTimer = async () => {
      const svc = getContainer().resolve(SHOPPER_AUTH_MODULE) as any
      const rows = await svc.listShopperEmailCodes({})
      for (const r of rows) await getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION).raw("update shopper_email_code set created_at = now() - interval '2 minutes' where id = ?", [r.id])
    }

    it("confirms an email with the code sent to it, and only then makes it the account email", async () => {
      const token = await signUp("9847051111")
      expect((await api.post("/store/v1/account/email/code", { email: "Leela@Example.com" }, as(token))).status).toBe(202)
      expect(emailCodes).toHaveLength(1)
      expect(emailCodes[0].to).toBe("leela@example.com")
      let c = await me(token)
      expect(c.email).toBeNull()
      expect(c.metadata.email_unconfirmed).toBe("leela@example.com")
      // The code isn't kept in the notification log.
      const [logged] = await getContainer().resolve(Modules.NOTIFICATION).listNotifications({ template: "shopper-email-code" } as never)
      expect((logged as any).data.code).toBe("••••••")

      // One code a minute.
      expect((await api.post("/store/v1/account/email/code", { email: "leela@example.com" }, as(token)).catch(fail)).status).toBe(400)

      const sent = emailCodes[0].code
      const wrong = await api.post("/store/v1/account/email", { code: sent === "000000" ? "111111" : "000000" }, as(token)).catch(fail)
      expect(wrong.status).toBe(400)
      expect((await me(token)).email).toBeNull()

      expect((await api.post("/store/v1/account/email", { code: sent }, as(token))).data).toEqual({ email: "leela@example.com", confirmed: true })
      c = await me(token)
      expect(c.email).toBe("leela@example.com")
      expect(c.metadata.email_unconfirmed).toBeUndefined()
      // A code works once.
      expect((await api.post("/store/v1/account/email", { code: sent }, as(token)).catch(fail)).status).toBe(400)
      // Already confirmed.
      expect((await api.post("/store/v1/account/email/code", { email: "leela@example.com" }, as(token)).catch(fail)).status).toBe(400)
    })

    it("refuses an email another account uses, after its code, and older codes stop working", async () => {
      const owner = await signUp("9847052222")
      await api.post("/store/v1/account/email/code", { email: "taken@example.com" }, as(owner))
      await api.post("/store/v1/account/email", { code: emailCodes.at(-1)!.code }, as(owner))
      expect((await me(owner)).email).toBe("taken@example.com")

      const token = await signUp("9847053333")
      await api.post("/store/v1/account/email/code", { email: "first@example.com" }, as(token))
      const firstCode = emailCodes.at(-1)!.code
      await skipEmailTimer()
      await api.post("/store/v1/account/email/code", { email: "taken@example.com" }, as(token))
      const takenCode = emailCodes.at(-1)!.code
      // The first code stopped working when the second was sent.
      if (firstCode !== takenCode) {
        expect((await api.post("/store/v1/account/email", { code: firstCode }, as(token)).catch(fail)).status).toBe(400)
      }
      const r = await api.post("/store/v1/account/email", { code: takenCode }, as(token)).catch(fail)
      expect(r.status).toBe(400)
      expect(r.data.message).toContain("already used by another account")
      expect((await me(token)).email).toBeNull()
      expect((await me(owner)).email).toBe("taken@example.com")
    })

    it("needs a signed-in shopper and a real email", async () => {
      expect((await api.post("/store/v1/account/email/code", { email: "x@example.com" }, store).catch(fail)).status).toBe(401)
      const token = await signUp("9847054444")
      expect((await api.post("/store/v1/account/email/code", { email: "not-an-email" }, as(token)).catch(fail)).status).toBe(400)
      expect((await api.post("/store/v1/account/email", { code: "123456" }, as(token)).catch(fail)).status).toBe(400)
    })
  },
})
