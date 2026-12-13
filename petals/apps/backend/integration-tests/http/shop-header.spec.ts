import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmCatalogueStructure from "../../src/migration-scripts/sbm-catalogue-structure"
import sbmShopNavigation from "../../src/migration-scripts/sbm-shop-navigation"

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
      await sbmCatalogueStructure({ container } as never)
      await sbmShopNavigation({ container } as never)
      const { data: keys } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "api_key", fields: ["token", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
      store = { headers: { "x-publishable-api-key": keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!.token } }
      const user = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "mike@test.local" }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      admin = {
        headers: {
          authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })}`,
        },
      }
    })

    it("lets the admin set the announcement, which the shop reads", async () => {
      expect((await api.get("/store/v1/brand-config", store)).data.brand_config.announcement).toBeNull()
      const { data } = await api.get("/admin/v1/brand-configs", admin)
      const id = data.brand_configs[0].id
      await api.post(`/admin/v1/brand-configs/${id}`, { announcement: "Hand-picked by Mike · Verified sellers" }, admin)
      expect((await api.get("/store/v1/brand-config", store)).data.brand_config.announcement).toBe("Hand-picked by Mike · Verified sellers")
      expect((await api.post(`/admin/v1/brand-configs/${id}`, { announcement: "<b>x</b>" }, admin).catch(fail)).status).toBe(400)
      expect((await api.post(`/admin/v1/brand-configs/${id}`, { announcement: "x".repeat(121) }, admin).catch(fail)).status).toBe(400)
    })

    it("marks the launch header categories in order, without overwriting the admin's choices", async () => {
      const { data } = await api.get("/store/product-categories?fields=handle,metadata&limit=50", store)
      const marked = data.product_categories
        .filter((c: { metadata: Record<string, unknown> | null }) => typeof c.metadata?.nav_rank === "number")
        .sort((a: any, b: any) => a.metadata.nav_rank - b.metadata.nav_rank)
        .map((c: { metadata: { nav_label: string } }) => c.metadata.nav_label)
      expect(marked).toEqual(["Women", "Men", "Ethnic", "Footwear", "Bags", "Skin care"])

      const products = getContainer().resolve(Modules.PRODUCT)
      const [bags] = await products.listProductCategories({ handle: "bags" })
      await products.updateProductCategories(bags.id, { metadata: { nav_rank: 9, nav_label: "Bags & totes" } })
      await sbmShopNavigation({ container: getContainer() } as never)
      const [after] = await products.listProductCategories({ handle: "bags" }, { select: ["metadata"] })
      expect(after.metadata).toMatchObject({ nav_rank: 9, nav_label: "Bags & totes" })
    })
  },
})
