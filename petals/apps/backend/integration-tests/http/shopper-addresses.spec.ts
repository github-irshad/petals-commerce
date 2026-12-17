import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import { SHOPPER_AUTH_MODULE } from "../../src/modules/shopper-auth"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

// Saved addresses (board #164): Indian addresses only, own addresses only, capped.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let codes: string[]

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({ name: "Selected by Mike" })
      const key = await container.resolve(Modules.API_KEY).createApiKeys({ title: "addr", type: "publishable", created_by: "test" })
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
    async function signUp(phone: string) {
      const svc = getContainer().resolve(SHOPPER_AUTH_MODULE) as any
      const [r] = await svc.listPhoneOtps({ phone: `+91${phone}` })
      if (r) await svc.updatePhoneOtps({ id: r.id, last_sent_at: new Date(Date.now() - 10 * 60_000) })
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      const v = await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)
      const done = await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Address Tester", adult: true, privacy_consent: true }, store)
      return done.data.token as string
    }

    const home = {
      address_name: "Home",
      first_name: "Anjali",
      last_name: "Menon",
      phone: "98470 12345",
      address_1: "12/340, Rose Villa, Panampilly Nagar",
      city: "Kochi",
      province: "kl",
      postal_code: "682036",
      country_code: "in",
    }

    it("saves Indian addresses, normalised, and refuses anything else", async () => {
      const token = await signUp("9847071111")
      const add = (body: object) => api.post("/store/customers/me/addresses", body, as(token)).catch(fail)

      const ok = await add({ ...home, is_default_shipping: true })
      expect(ok.status).toBe(200)
      const saved = ok.data.customer.addresses[0]
      expect(saved).toMatchObject({ address_name: "Home", phone: "+919847012345", province: "KL", country_code: "in", is_default_shipping: true })

      for (const [bad, msg] of [
        [{ postal_code: "68203" }, "PIN"],
        [{ postal_code: "082036" }, "PIN"],
        [{ province: "XX" }, "state"],
        [{ phone: "12345" }, "mobile"],
        [{ country_code: "us" }, "India"],
        [{ city: "<b>K</b>" }, "plain text"],
        [{ address_1: "" }, "house"],
      ] as [object, string][]) {
        const r = await add({ ...home, ...bad })
        expect(r.status).toBe(400)
        expect(String(r.data.message).toLowerCase()).toContain(msg.toLowerCase())
      }
      // No metadata on saved addresses.
      expect((await add({ ...home, metadata: { x: 1 } })).status).toBe(400)
      // Country defaults to India.
      const { country_code: _c, ...noCountry } = home
      expect((await add(noCountry)).data.customer.addresses.every((a: any) => a.country_code === "in")).toBe(true)
    })

    it("edits, sets the default and removes only the shopper's own addresses", async () => {
      const token = await signUp("9847072222")
      const other = await signUp("9847073333")
      const first = (await api.post("/store/customers/me/addresses", { ...home, is_default_shipping: true }, as(token))).data.customer.addresses[0]
      const work = (await api.post("/store/customers/me/addresses", { ...home, address_name: "Work", address_1: "4th floor, Infopark Phase 1", postal_code: "682042" }, as(token))).data.customer.addresses.find((a: any) => a.address_name === "Work")

      const edited = await api.post(`/store/customers/me/addresses/${work.id}`, { city: "Kakkanad", is_default_shipping: true }, as(token))
      const list = edited.data.customer.addresses
      expect(list.find((a: any) => a.id === work.id)).toMatchObject({ city: "Kakkanad", is_default_shipping: true })
      expect(list.find((a: any) => a.id === first.id).is_default_shipping).toBe(false)
      expect((await api.post(`/store/customers/me/addresses/${work.id}`, { postal_code: "12" }, as(token)).catch(fail)).status).toBe(400)

      // Another shopper can't touch it.
      expect((await api.post(`/store/customers/me/addresses/${work.id}`, { city: "Elsewhere" }, as(other)).catch(fail)).status).toBe(404)
      expect((await api.delete(`/store/customers/me/addresses/${work.id}`, as(other)).catch(fail)).status).toBe(404)

      await api.delete(`/store/customers/me/addresses/${work.id}`, as(token))
      const after = (await api.get("/store/customers/me/addresses", as(token))).data.addresses
      expect(after.map((a: any) => a.id)).toEqual([first.id])
    })

    it("keeps at most 20 addresses per account", async () => {
      const token = await signUp("9847074444")
      for (let i = 0; i < 20; i++) {
        expect((await api.post("/store/customers/me/addresses", { ...home, address_name: `A${i}` }, as(token))).status).toBe(200)
      }
      const r = await api.post("/store/customers/me/addresses", home, as(token)).catch(fail)
      expect(r.status).toBe(400)
      expect(r.data.message).toContain("up to 20")
    })
  },
})
