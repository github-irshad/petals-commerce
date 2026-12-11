import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  ContainerRegistrationKeys,
  generateJwtToken,
  Modules,
} from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createSalesChannelsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
} from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import { SBM } from "../../src/lib/sbm-channel"

jest.setTimeout(3 * 60 * 1000)

type Headers = { headers: Record<string, string> }
const fail = (error: { response: { status: number } }) => error.response

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let sbmKey: Headers
    let otherKey: Headers
    let admin: Headers
    let configId: string

    beforeEach(async () => {
      const container = getContainer()
      const query = container.resolve(ContainerRegistrationKeys.QUERY)

      await regionIndiaGst({ container })
      await salesChannelSbm({ container })
      await sbmBrandConfig({ container })
      await sbmBrandConfig({ container }) // no duplicates on a second run

      const { data: keys } = await query.graph({
        entity: "api_key",
        fields: ["token"],
        filters: { title: SBM.publishableKeyTitle },
      })
      sbmKey = { headers: { "x-publishable-api-key": keys[0].token } }

      const { data: configs } = await query.graph({ entity: "brand_config", fields: ["id"] })
      expect(configs).toHaveLength(1)
      configId = configs[0].id

      // A second brand without settings yet.
      const {
        result: [channel],
      } = await createSalesChannelsWorkflow(container).run({
        input: { salesChannelsData: [{ name: "Other brand" }] },
      })
      const {
        result: [key],
      } = await createApiKeysWorkflow(container).run({
        input: { api_keys: [{ title: "Other brand", type: "publishable", created_by: "test" }] },
      })
      await linkSalesChannelsToApiKeyWorkflow(container).run({
        input: { id: key.id, add: [channel.id] },
      })
      otherKey = { headers: { "x-publishable-api-key": key.token } }

      // An admin user with a signed session token.
      const user = await container.resolve(Modules.USER).createUsers({ email: "admin@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({
        provider_identities: [{ provider: "emailpass", entity_id: "admin@test.local" }],
        app_metadata: { user_id: user.id },
      })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      const token = generateJwtToken(
        { actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: { user_id: user.id } },
        { secret: projectConfig.http.jwtSecret, expiresIn: "1h" }
      )
      admin = { headers: { authorization: `Bearer ${token}` } }
    })

    describe("GET /store/v1/brand-config", () => {
      it("returns the public settings of the key's brand", async () => {
        const { status, data } = await api.get("/store/v1/brand-config", sbmKey)

        expect(status).toBe(200)
        expect(data.brand_config).toMatchObject({
          handle: "selected-by-mike",
          name: "Selected by Mike",
          theme_key: "sbm",
          return_window_days: 7,
          cod_enabled: false,
        })
        // Internal settings are not exposed to shoppers.
        expect(data.brand_config).not.toHaveProperty("return_rules")
        expect(data.brand_config).not.toHaveProperty("notification_templates")
        expect(data.brand_config).not.toHaveProperty("shipping_rules")
      })

      it("returns 404 for a brand without settings", async () => {
        const res = await api.get("/store/v1/brand-config", otherKey).catch(fail)
        expect(res.status).toBe(404)
      })

      it("requires a publishable key", async () => {
        const res = await api.get("/store/v1/brand-config").catch(fail)
        expect(res.status).toBe(400)
      })
    })

    describe("POST /admin/v1/brand-configs/:id", () => {
      it("rejects requests without an admin session", async () => {
        const res = await api
          .post(`/admin/v1/brand-configs/${configId}`, { return_window_days: 10 })
          .catch(fail)
        expect(res.status).toBe(401)
      })

      it("rejects fields outside the whitelist", async () => {
        const res = await api
          .post(`/admin/v1/brand-configs/${configId}`, { handle: "hijacked" }, admin)
          .catch(fail)
        expect(res.status).toBe(400)
      })

      it("updates allowed fields and the store sees the change", async () => {
        const { status, data } = await api.post(
          `/admin/v1/brand-configs/${configId}`,
          { return_window_days: 10, support_email: "help@selectedbymike.in" },
          admin
        )
        expect(status).toBe(200)
        expect(data.brand_config).toMatchObject({
          return_window_days: 10,
          support_email: "help@selectedbymike.in",
          handle: "selected-by-mike",
        })

        const store = await api.get("/store/v1/brand-config", sbmKey)
        expect(store.data.brand_config.return_window_days).toBe(10)
      })

      it("lists configs with their sales channel", async () => {
        const { data } = await api.get("/admin/v1/brand-configs", admin)
        expect(data.brand_configs).toHaveLength(1)
        expect(data.brand_configs[0].sales_channel.name).toBe(SBM.salesChannel.name)
      })
    })
  },
})
