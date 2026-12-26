import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import { BRAND_CONFIG_MODULE } from "../../src/modules/brand-config"
import { customerToken } from "../../src/lib/shopper-session"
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
      await sbmBrandConfig({ container } as never)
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
      expect(await sessionsOf(laptopC)).toHaveLength(1)

      // Signing in again on the phone works as usual.
      const again = (await signIn("9847066666")).token!
      expect((await me(again)).status).toBe(200)
      expect((await me(laptopC)).status).toBe(200)
    })

    const phoneUa = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36"
    const sessionsOf = async (token: string) => (await api.get("/store/v1/account/sessions", as(token))).data.sessions as Record<string, any>[]
    async function account(phone: string) {
      const first = await signIn(phone)
      const r = await api.post("/store/v1/auth/otp/signup", { ticket: first.signup_ticket, full_name: "Leela Nair", adult: true, privacy_consent: true }, { headers: { ...store.headers, "x-sbm-client-ua": phoneUa } })
      return r.data.token as string
    }

    it("a sign-in on a 6th device ends the oldest session, and the cap comes from the brand's settings (#206)", async () => {
      const container = getContainer()
      const tokens = [await account("9847011111")]
      // Straight from the server: one number gets only a few codes an hour.
      const customerId = (await me(tokens[0])).data.customer.id
      const [identity] = await container.resolve(Modules.AUTH).listAuthIdentities({ app_metadata: { customer_id: customerId } } as never)
      for (let i = 0; i < 4; i++) tokens.push(await customerToken(container, customerId, identity.id, { device: "Chrome on Mac", cap: 5 }))
      for (const t of tokens) expect((await me(t)).status).toBe(200)
      expect((await sessionsOf(tokens[4])).length).toBe(5)

      tokens.push((await signIn("9847011111")).token!)
      expect((await me(tokens[0])).status).toBe(401)
      expect((await api.get("/store/v1/account/data", as(tokens[0])).catch(fail)).status).toBe(401)
      for (const t of tokens.slice(1)) expect((await me(t)).status).toBe(200)

      const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "sales_channel", fields: ["brand_config.id"], filters: { name: "Selected by Mike" } })
      const brands = container.resolve(BRAND_CONFIG_MODULE) as any
      const brandId = (data[0] as any).brand_config?.id
      expect(brandId).toBeTruthy()
      await brands.updateBrandConfigs({ id: brandId, max_shopper_sessions: 2 })
      tokens.push((await signIn("9847011111")).token!)
      expect(await Promise.all(tokens.map(async (t) => (await me(t)).status))).toEqual([401, 401, 401, 401, 401, 200, 200])
    })

    it("lists the shopper's devices and signs one out, only their own (#206)", async () => {
      const phone = await account("9847022222")
      const laptop = (await signIn("9847022222")).token!
      const other = await account("9847033333")
      const mine = await sessionsOf(laptop)
      expect(mine.map((s) => s.current)).toEqual([true, false])
      expect(mine[1].device).toBe("Chrome on Android")
      expect(Object.keys(mine[0]).sort()).toEqual(["current", "device", "id", "last_seen_at", "signed_in_at"])
      expect((await sessionsOf(other)).some((s) => mine.some((m) => m.id === s.id))).toBe(false)

      // Someone else's device: not found, and it stays signed in.
      expect((await api.post(`/store/v1/account/sessions/${mine[1].id}/end`, {}, as(other)).catch(fail)).status).toBe(404)
      expect((await me(phone)).status).toBe(200)
      expect((await api.post(`/store/v1/account/sessions/${mine[1].id}/end`, {}, as(laptop))).data).toEqual({ ended: true })
      expect((await me(phone)).status).toBe(401)
      expect((await me(laptop)).status).toBe(200)

      // No way around the cap with Medusa's token refresh.
      expect((await api.post("/auth/token/refresh", {}, as(laptop)).catch(fail)).status).toBe(401)
      // Signing out ends the token itself, not only the cookie.
      expect((await api.post("/store/v1/account/sessions/current/end", {}, as(laptop))).data).toEqual({ ended: true })
      expect((await me(laptop)).status).toBe(401)
    })

    it("needs a signed-in shopper", async () => {
      expect((await api.post("/store/v1/account/sessions/end-others", {}, store).catch(fail)).status).toBe(401)
      expect((await api.get("/store/v1/account/sessions", store).catch(fail)).status).toBe(401)
    })
  },
})
