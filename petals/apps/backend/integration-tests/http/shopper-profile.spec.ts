import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import { SHOPPER_AUTH_MODULE } from "../../src/modules/shopper-auth"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

// Profile, message preferences and change number (board #162).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let codes: string[]

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({ name: "Selected by Mike" })
      const key = await container.resolve(Modules.API_KEY).createApiKeys({ title: "prof", type: "publishable", created_by: "test" })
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
    const skipTimer = async (e164: string) => {
      const svc = getContainer().resolve(SHOPPER_AUTH_MODULE) as any
      const [r] = await svc.listPhoneOtps({ phone: e164 })
      if (r) await svc.updatePhoneOtps({ id: r.id, last_sent_at: new Date(Date.now() - 10 * 60_000) })
    }
    async function signIn(phone: string): Promise<{ token?: string; signup_ticket?: string }> {
      await skipTimer(`+91${phone}`)
      const before = codes.length
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      expect(codes.length).toBe(before + 1)
      return (await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)).data
    }
    async function signUp(phone: string, name: string) {
      const v = await signIn(phone)
      const done = await api.post("/store/v1/auth/otp/signup", { ticket: v.signup_ticket, full_name: name, adult: true, privacy_consent: true }, store)
      return done.data.token as string
    }

    it("updates only the allowed profile fields, and keeps consents", async () => {
      const token = await signUp("9847081111", "Asha Pillai")
      // Medusa's own update is closed: no setting the phone or overwriting consents.
      const tamper = await api.post("/store/customers/me", { phone: "+919999999999", metadata: { privacy_consent_at: null } }, as(token)).catch(fail)
      expect(tamper.status).toBe(404)

      const save = await api.post(
        "/store/v1/account/profile",
        { full_name: "Asha  K Pillai", email: "Asha@Example.com", birthday: "1994-08-15", sizes: { top: "M", shoe: "UK 6" }, message_prefs: { picks: true, offers: false } },
        as(token)
      )
      expect(save.data).toEqual({ saved: true })
      const c = (await me(token)).data.customer
      expect(c).toMatchObject({ first_name: "Asha", last_name: "K Pillai", phone: "+919847081111", email: null })
      expect(c.metadata).toMatchObject({ email_unconfirmed: "asha@example.com", birthday: "1994-08-15", sizes: { top: "M", shoe: "UK 6" } })
      // Message choices live in their own model with consent times (#92), not in metadata.
      expect(c.metadata.message_prefs).toBeUndefined()
      const prefs = (await api.get("/store/v1/account/messages", as(token))).data.message_preferences
      expect(prefs).toMatchObject({ picks: { on: true }, offers: { on: false } })
      expect(c.metadata.privacy_consent_at).toBeTruthy()
      expect(c.metadata.adult_confirmed_at).toBeTruthy()

      // Clearing optional fields removes them.
      await api.post("/store/v1/account/profile", { email: "", birthday: "", sizes: {} }, as(token))
      const cleared = (await me(token)).data.customer.metadata
      expect(cleared.email_unconfirmed).toBeUndefined()
      expect(cleared.birthday).toBeUndefined()
      expect(cleared.sizes).toBeUndefined()
      expect((await api.get("/store/v1/account/messages", as(token))).data.message_preferences.picks.on).toBe(true)

      const bad = (body: object) => api.post("/store/v1/account/profile", body, as(token)).catch(fail)
      expect((await bad({ birthday: "2999-01-01" })).status).toBe(400)
      expect((await bad({ full_name: "<b>x</b>" })).status).toBe(400)
      expect((await bad({ phone: "+919999999999" })).status).toBe(400)
      expect((await bad({ metadata: { privacy_consent_at: null } })).status).toBe(400)
      expect((await api.post("/store/v1/account/profile", { full_name: "X Y" }, store).catch(fail)).status).toBe(401)
    })

    // Both codes, current number first (so a stolen session can't move the account), then the new one.
    async function codesFor(token: string, current: string, next: string) {
      await skipTimer(`+91${current}`)
      expect((await api.post("/store/v1/account/phone/current-code", {}, as(token))).status).toBe(202)
      const currentCode = codes.at(-1)!
      await skipTimer(`+91${next}`)
      expect((await api.post("/store/v1/account/phone/code", { phone: next }, as(token))).status).toBe(202)
      return { current_code: currentCode, code: codes.at(-1)! }
    }
    const other = (c: string) => (c === "000000" ? "111111" : "000000")

    it("changes the number with codes from both numbers, ends other sessions, tells the old number, and frees it", async () => {
      const token = await signUp("9847082222", "Ravi Menon")
      const otherDevice = (await signIn("9847082222")).token!
      const customerId = (await me(token)).data.customer.id

      expect((await api.post("/store/v1/account/phone/code", { phone: "9847082222" }, as(token)).catch(fail)).status).toBe(400)
      let c = await codesFor(token, "9847082222", "9847083333")
      // The new number's code alone isn't enough.
      expect((await api.post("/store/v1/account/phone", { phone: "9847083333", code: c.code }, as(token)).catch(fail)).status).toBe(400)
      // A wrong code for the current number changes nothing.
      const wrongCurrent = await api.post("/store/v1/account/phone", { phone: "9847083333", code: c.code, current_code: other(c.current_code) }, as(token)).catch(fail)
      expect(wrongCurrent.status).toBe(400)
      expect(wrongCurrent.data.message).toContain("current number")
      expect((await me(token)).data.customer.phone).toBe("+919847082222")

      c = await codesFor(token, "9847082222", "9847083333")
      const notifications = getContainer().resolve(Modules.NOTIFICATION)
      const changed = await api.post("/store/v1/account/phone", { phone: "9847083333", ...c }, as(token))
      const fresh = changed.data.token as string
      expect((await me(fresh)).data.customer).toMatchObject({ id: customerId, phone: "+919847083333" })
      // Every other session, including the one that made the change, has ended.
      expect((await me(token)).status).toBe(401)
      expect((await me(otherDevice)).status).toBe(401)
      // The old number is told.
      const told = await notifications.listNotifications({ to: "+919847082222", template: "shopper-phone-changed" } as never)
      expect(told).toHaveLength(1)
      expect((told[0] as any).data).toEqual({ new_phone_last4: "3333" })

      // The new number signs in to the same account; the old one is free for a new sign-up.
      const viaNew = await signIn("9847083333")
      expect((await me(viaNew.token!)).data.customer.id).toBe(customerId)
      const viaOld = await signIn("9847082222")
      expect(viaOld.token).toBeUndefined()
      expect(viaOld.signup_ticket).toBeTruthy()
    })

    it("refuses a number that belongs to another account, after its code, and changes nothing", async () => {
      await signUp("9847084444", "Owner Of Number")
      const token = await signUp("9847085555", "Someone Else")
      const c = await codesFor(token, "9847085555", "9847084444")
      const r = await api.post("/store/v1/account/phone", { phone: "9847084444", ...c }, as(token)).catch(fail)
      expect(r.status).toBe(400)
      expect(r.data.message).toContain("already linked to another account")
      expect((await me(token)).data.customer.phone).toBe("+919847085555")
    })
  },
})
