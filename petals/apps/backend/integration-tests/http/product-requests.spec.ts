import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      const [channel] = await container.resolve(Modules.SALES_CHANNEL).listSalesChannels({ name: "Selected by Mike" })
      const key = await container.resolve(Modules.API_KEY).createApiKeys({ title: "nl", type: "publishable", created_by: "test" })
      await container.resolve(ContainerRegistrationKeys.LINK).create({ [Modules.API_KEY]: { publishable_key_id: key.id }, [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id } })
      store = { headers: { "x-publishable-api-key": key.token } }

      const user = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "mike@test.local" }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      admin = {
        headers: {
          authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })}`,
        },
      }
    })

    it("saves a shopper's request and lists it in admin, where its status can change", async () => {
      expect((await api.post("/store/v1/product-requests", { query: "Kasavu saree with gold border", details: "For Onam, under ₹5,000", email: "Asha@Example.com" }, store)).status).toBe(201)
      await api.post("/store/v1/product-requests", { query: "Linen shirt" }, store)

      const list = (await api.get("/admin/v1/product-requests", admin)).data
      expect(list.count).toBe(2)
      const find = (q: string) => list.product_requests.find((r: { query: string }) => r.query === q)
      expect(find("Linen shirt")).toMatchObject({ status: "new", email: null })
      const saree = find("Kasavu saree with gold border")
      expect(saree).toMatchObject({ query: "Kasavu saree with gold border", details: "For Onam, under ₹5,000", email: "asha@example.com" })

      await api.post(`/admin/v1/product-requests/${saree.id}`, { status: "added", admin_note: "Asked Kochi Looms." }, admin)
      const added = (await api.get("/admin/v1/product-requests?status=added", admin)).data
      expect(added.product_requests.map((r: { id: string }) => r.id)).toEqual([saree.id])
      expect(added.product_requests[0].admin_note).toBe("Asked Kochi Looms.")
    })

    it("refuses bad requests", async () => {
      const post = (body: object) => api.post("/store/v1/product-requests", body, store).catch(fail)
      expect((await post({ query: "x" })).status).toBe(400)
      expect((await post({ query: "<script>alert(1)</script>" })).status).toBe(400)
      expect((await post({ query: "Saree", email: "nope" })).status).toBe(400)
      expect((await post({ query: "Saree", status: "added" })).status).toBe(400)
      expect((await api.post("/store/v1/product-requests", { query: "Saree" }).catch(fail)).status).toBe(400)
      expect((await api.get("/admin/v1/product-requests", store).catch(fail)).status).toBe(401)
      expect((await api.get("/admin/v1/product-requests?limit=500", admin).catch(fail)).status).toBe(400)
      expect((await api.post("/admin/v1/product-requests/preq_nope", { status: "added" }, admin).catch(fail)).status).toBe(404)
      expect((await api.post("/admin/v1/product-requests/preq_nope", { status: "done" }, admin).catch(fail)).status).toBe(400)
    })
  },
})
