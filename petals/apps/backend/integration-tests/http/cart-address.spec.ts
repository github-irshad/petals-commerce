import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

// Bag addresses must be Indian; a GSTIN is the only extra on billing (#174, #175).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let regionId: string
    let codes: string[]

    beforeEach(async () => {
      const container = getContainer()
      await regionIndiaGst({ container })
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: regions } = await query.graph({ entity: "region", fields: ["id"], filters: { name: "India" } })
      regionId = regions[0].id
      const { data: keys } = await query.graph({ entity: "api_key", fields: ["token", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
      const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
      store = { headers: { "x-publishable-api-key": sbmKey.token } }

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
      await api.post("/store/v1/auth/otp/send", { phone }, store)
      const v = await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)
      return (await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Bill Tester", adult: true, privacy_consent: true }, store)).data.token as string
    }

    const home = { first_name: "Asha", phone: "9800012345", address_1: "12 Church Street", city: "Bengaluru", province: "in-ka", postal_code: "560001", country_code: "in" }

    it("accepts an Indian address and stores the state as its code", async () => {
      const { data } = await api.post("/store/carts", { region_id: regionId }, store)
      const r = await api.post(`/store/carts/${data.cart.id}`, { shipping_address: home, billing_address: home }, store)
      expect(r.status).toBe(200)
      expect(r.data.cart.shipping_address).toMatchObject({ province: "KA", postal_code: "560001", phone: "+919800012345", country_code: "in" })
    })

    it("refuses addresses outside India, bad PIN codes, HTML and extra fields", async () => {
      const { data } = await api.post("/store/carts", { region_id: regionId }, store)
      const post = (body: object) => api.post(`/store/carts/${data.cart.id}`, body, store).catch(fail)
      for (const bad of [
        { shipping_address: { ...home, country_code: "us" } },
        { shipping_address: { ...home, postal_code: "56001" } },
        { shipping_address: { ...home, province: "ZZ" } },
        { shipping_address: { ...home, address_1: "<script>x</script>" } },
        { shipping_address: { ...home, metadata: { gstin: "29ABCDE1234F1Z5" } } },
        { billing_address: { ...home, metadata: { note: "hi" } } },
      ]) {
        const r = await post(bad)
        expect(r.status).toBe(400)
      }
      // And on a new bag too.
      expect((await api.post("/store/carts", { region_id: regionId, shipping_address: { ...home, country_code: "us" } }, store).catch(fail)).status).toBe(400)
    })

    it("takes a GSTIN on the billing address only when it is valid and from the billing state", async () => {
      const { data } = await api.post("/store/carts", { region_id: regionId }, store)
      const post = (body: object) => api.post(`/store/carts/${data.cart.id}`, body, store).catch(fail)
      expect((await post({ billing_address: { ...home, metadata: { gstin: "29ABCDE1234F1Z" } } })).status).toBe(400)
      const wrongState = await post({ billing_address: { ...home, metadata: { gstin: "32ABCDE1234F1Z5" } } })
      expect(wrongState.status).toBe(400)
      expect(wrongState.data.message).toMatch(/different state/)
      // A billing address must be sent whole, so a GSTIN can't be left beside an unchecked state.
      expect((await post({ billing_address: { province: "KL", metadata: { gstin: "32ABCDE1234F1Z5" } } })).status).toBe(400)
      expect((await post({ billing_address: { metadata: { gstin: "29ABCDE1234F1Z5" } } })).status).toBe(400)
      const ok = await post({ billing_address: { ...home, company: "Asha Textiles", metadata: { gstin: "29abcde1234f1z5" } } })
      expect(ok.status).toBe(200)
      const { data: saved } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["billing_address.company", "billing_address.metadata"], filters: { id: data.cart.id } })
      expect(saved[0].billing_address).toMatchObject({ company: "Asha Textiles", metadata: { gstin: "29ABCDE1234F1Z5" } })

      // Moving the billing address to Kerala without a GSTIN clears the stored one.
      expect((await post({ billing_address: { ...home, province: "KL", postal_code: "682016", city: "Kochi" } })).status).toBe(200)
      const { data: after } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["billing_address.province", "billing_address.metadata"], filters: { id: data.cart.id } })
      expect(after[0].billing_address).toMatchObject({ province: "KL", metadata: { gstin: null } })
    })

    it("shows the bag's GSTIN only to the signed-in shopper who owns it", async () => {
      const asha = await signUp("9811111111")
      const ravi = await signUp("9822222222")
      const { data } = await api.post("/store/carts", { region_id: regionId }, as(asha))
      const id = data.cart.id
      await api.post(`/store/carts/${id}`, { billing_address: { ...home, company: "Asha Textiles", metadata: { gstin: "29ABCDE1234F1Z5" } } }, as(asha))

      expect((await api.get(`/store/v1/carts/${id}/billing`, as(asha))).data.billing).toEqual({ gstin: "29ABCDE1234F1Z5" })
      expect((await api.get(`/store/v1/carts/${id}/billing`, as(ravi)).catch(fail)).status).toBe(404)
      expect((await api.get(`/store/v1/carts/${id}/billing`, store).catch(fail)).status).toBe(401)

      // Medusa's own cart routes never show it either, whatever fields are asked for.
      for (const fields of ["*billing_address", "billing_address.*", "billing_address.metadata", "+billing_address.metadata", "*shipping_address,*billing_address"]) {
        for (const who of [store, as(ravi), as(asha)]) {
          const r = await api.get(`/store/carts/${id}?fields=${encodeURIComponent(fields)}`, who).catch(fail)
          expect(JSON.stringify(r.data)).not.toContain("29ABCDE1234F1Z5")
        }
      }
    })
  },
})
