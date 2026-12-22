import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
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

    beforeEach(async () => {
      const container = getContainer()
      await regionIndiaGst({ container })
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: regions } = await query.graph({ entity: "region", fields: ["id"], filters: { name: "India" } })
      regionId = regions[0].id
      const { data: keys } = await query.graph({ entity: "api_key", fields: ["token"], filters: { type: "publishable" } })
      store = { headers: { "x-publishable-api-key": keys[0].token } }
    })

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
      const ok = await post({ billing_address: { ...home, company: "Asha Textiles", metadata: { gstin: "29abcde1234f1z5" } } })
      expect(ok.status).toBe(200)
      const { data: saved } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["billing_address.company", "billing_address.metadata"], filters: { id: data.cart.id } })
      expect(saved[0].billing_address).toMatchObject({ company: "Asha Textiles", metadata: { gstin: "29ABCDE1234F1Z5" } })
    })
  },
})
