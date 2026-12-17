import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import { SHOPPER_AUTH_MODULE } from "../../src/modules/shopper-auth"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

// Sign out on my other devices (board #166, #35).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let codes: string[]

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({ name: "Selected by Mike" })
      const key = await container.resolve(Modules.API_KEY).createApiKeys({ title: "sess", type: "publishable", created_by: "test" })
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

    const as = (token: string) => ({ headers: { ...store.headers, authorization: `Bearer ${token}` } })
    const me = (token: string) => api.get("/store/customers/me", as(token)).catch(fail)
    const skipTimer = async (phone: string) => {
      const svc = getContainer().resolve(SHOPPER_AUTH_MODULE) as any
      const [r] = await svc.listPhoneOtps({ phone })
      await svc.updatePhoneOtps({ id: r.id, last_sent_at: new Date(Date.now() - 10 * 60_000) })
    }
    const signIn = async (phone: string) => {
      await skipTimer(`+91${phone}`).catch(() => undefined)
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      const v = await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)
      return v.data as { token?: string; signup_ticket?: string }
    }

    it("ends every other session, keeps this one with a fresh token, and refuses old tokens everywhere", async () => {
      const first = await signIn("9847066666")
      const created = await api.post("/store/v1/auth/otp/signup", { ticket: first.signup_ticket, full_name: "Leela Nair", adult: true, privacy_consent: true }, store)
      const phoneA = created.data.token as string
      const laptopB = (await signIn("9847066666")).token!
      expect((await me(phoneA)).status).toBe(200)
      expect((await me(laptopB)).status).toBe(200)

      // A token made before session versions existed is accepted until sessions are ended.
      const container = getContainer()
      const customerId = (await me(phoneA)).data.customer.id
      const [identity] = await container.resolve(Modules.AUTH).listAuthIdentities({ app_metadata: { customer_id: customerId } } as never)
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      const legacy = generateJwtToken({ actor_id: customerId, actor_type: "customer", auth_identity_id: identity.id, app_metadata: { customer_id: customerId } }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })
      expect((await me(legacy)).status).toBe(200)

      // From the laptop: sign out everywhere else.
      const ended = await api.post("/store/v1/account/sessions/end-others", {}, as(laptopB))
      const laptopC = ended.data.token as string
      expect(laptopC).toBeTruthy()

      for (const old of [phoneA, laptopB, legacy]) {
        const r = await me(old)
        expect(r.status).toBe(401)
        expect((await api.get("/store/v1/account/data", as(old)).catch(fail)).status).toBe(401)
      }
      expect((await me(laptopC)).status).toBe(200)
      expect((await api.get("/store/v1/account/data", as(laptopC))).status).toBe(200)

      // Signing in again on the phone works as usual.
      const again = (await signIn("9847066666")).token!
      expect((await me(again)).status).toBe(200)
      expect((await me(laptopC)).status).toBe(200)
    })

    it("needs a signed-in shopper", async () => {
      expect((await api.post("/store/v1/account/sessions/end-others", {}, store).catch(fail)).status).toBe(401)
    })
  },
})
