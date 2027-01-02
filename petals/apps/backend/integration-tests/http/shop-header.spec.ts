import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { ensureDemoSeller } from "../../src/lib/demo-seller"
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

    describe("shop categories (#295)", () => {
      const add = async (title: string, handle: string, status: ProductStatus = ProductStatus.PUBLISHED) => {
        const container = getContainer()
        const [category] = await container.resolve(Modules.PRODUCT).listProductCategories({ handle })
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "brand_config", fields: ["sales_channel.id"] })
        const { result } = await createProductsWorkflow(container).run({
          input: {
            additional_data: { seller_id: await ensureDemoSeller(container) },
            products: [
              {
                title,
                status,
                category_ids: [category.id],
                options: [{ title: "Size", values: ["One"] }],
                variants: [{ title: "One", options: { Size: "One" }, manage_inventory: false, prices: [{ currency_code: "inr", amount: 500 }] }],
                sales_channels: [{ id: data[0].sales_channel!.id }],
              },
            ],
          },
        })
        return { product: result[0].id, category: category.id }
      }
      const shown = async () => (await api.get("/store/v1/shop-categories", store)).data.categories as { handle: string; label: string; product_count: number; in_menu: boolean; in_header: boolean }[]
      const handles = async () => (await shown()).filter((c) => c.in_menu).map((c) => c.handle)

      it("shows a category only while shoppers can see a product in it or a sub-category", async () => {
        expect(await shown()).toEqual([])
        await add("Draft bag", "bags", ProductStatus.DRAFT)
        expect(await shown()).toEqual([])

        const { product } = await add("Hair oil", "hair-care")
        expect(await shown()).toEqual([expect.objectContaining({ handle: "hair-care", label: "Hair care", product_count: 1, in_header: true })])

        // Fabrics is under Ethnic wear, which has a header position; hair care doesn't, so it follows.
        await add("Kasavu fabric", "fabrics")
        expect(await handles()).toEqual(["ethnic-wear", "hair-care"])

        await getContainer().resolve(Modules.PRODUCT).updateProducts(product, { status: ProductStatus.DRAFT })
        expect(await handles()).toEqual(["ethnic-wear"])
      })

      it("lets the admin hide and show a category, keeping its other settings and its products on sale", async () => {
        const { category } = await add("Face oil", "skin-care")
        await add("Hair oil", "hair-care")
        const row = async () => (await api.get("/admin/v1/shop-categories", admin)).data.categories.find((c: { id: string }) => c.id === category)
        expect(await row()).toMatchObject({ product_count: 1, hidden: false, live: true })
        expect((await api.get("/admin/v1/shop-categories", admin)).data.categories.find((c: { handle: string }) => c.handle === "footwear")).toMatchObject({ product_count: 0, live: false })

        const { data } = await api.post(`/admin/v1/shop-categories/${category}`, { shown: false }, admin)
        expect(data.category).toMatchObject({ hidden: true, live: false, label: "Skin care" })
        expect(await handles()).toEqual(["hair-care"])
        // Still sent for the search filter and the footer (EC-339).
        expect((await shown()).find((c) => c.handle === "skin-care")).toMatchObject({ in_menu: false, in_header: false, product_count: 1 })
        expect((await api.get(`/store/v1/products?category_id=${category}`, store)).data.count).toBe(1)

        await api.post(`/admin/v1/shop-categories/${category}`, { shown: true }, admin)
        expect(await handles()).toEqual(["skin-care", "hair-care"])
        const [after] = await getContainer().resolve(Modules.PRODUCT).listProductCategories({ id: category }, { select: ["metadata"] })
        expect(after.metadata).toMatchObject({ nav_rank: 6, nav_label: "Skin care" })
      })

      it("refuses shoppers, unknown fields and sub-categories", async () => {
        const [fabrics] = await getContainer().resolve(Modules.PRODUCT).listProductCategories({ handle: "fabrics" })
        const url = `/admin/v1/shop-categories/${fabrics.id}`
        expect((await api.get("/admin/v1/shop-categories").catch(fail)).status).toBe(401)
        expect((await api.post(url, { shown: false }).catch(fail)).status).toBe(401)
        expect((await api.post(url, { shown: false, name: "x" }, admin).catch(fail)).status).toBe(400)
        expect((await api.post(url, { shown: false }, admin).catch(fail)).status).toBe(404)
      })
    })
  },
})
