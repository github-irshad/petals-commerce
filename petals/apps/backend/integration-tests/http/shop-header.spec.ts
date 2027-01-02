import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import { ensureDemoSeller } from "../../src/lib/demo-seller"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmCatalogueStructure from "../../src/migration-scripts/sbm-catalogue-structure"
import { setProductAttributesWorkflow } from "../../src/workflows/set-product-attributes"
import sbmShopNavigation from "../../src/migration-scripts/sbm-shop-navigation"
import sbmTopOrder from "../../src/migration-scripts/sbm-top-order"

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
      await sbmTopOrder({ container } as never)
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

    it("puts the main categories in order, without overwriting the admin's choices", async () => {
      const { data } = await api.get("/store/product-categories?fields=name,handle,metadata&limit=50", store)
      const marked = data.product_categories
        .filter((c: { metadata: Record<string, unknown> | null }) => typeof c.metadata?.nav_rank === "number")
        .sort((a: any, b: any) => a.metadata.nav_rank - b.metadata.nav_rank)
        .map((c: { name: string }) => c.name)
      expect(marked).toEqual(["Women", "Men", "Hair and skin", "Footwear", "Bags", "Accessories"])

      const products = getContainer().resolve(Modules.PRODUCT)
      const [men] = await products.listProductCategories({ handle: "mens-wear" })
      await products.updateProductCategories(men.id, { metadata: { nav_rank: 9 } })
      await sbmShopNavigation({ container: getContainer() } as never)
      const [after] = await products.listProductCategories({ handle: "mens-wear" }, { select: ["metadata"] })
      expect(after.metadata).toMatchObject({ nav_rank: 9 })
    })

    describe("shop categories (#295)", () => {
      const add = async (title: string, handle: string | string[], status: ProductStatus = ProductStatus.PUBLISHED) => {
        const container = getContainer()
        const found = await container.resolve(Modules.PRODUCT).listProductCategories({ handle })
        const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "brand_config", fields: ["sales_channel.id"] })
        const { result } = await createProductsWorkflow(container).run({
          input: {
            additional_data: { seller_id: await ensureDemoSeller(container) },
            products: [
              {
                title,
                status,
                category_ids: found.map((c) => c.id),
                options: [{ title: "Size", values: ["One"] }],
                variants: [{ title: "One", options: { Size: "One" }, manage_inventory: false, prices: [{ currency_code: "inr", amount: 500 }] }],
                sales_channels: [{ id: data[0].sales_channel!.id }],
              },
            ],
          },
        })
        return { product: result[0].id, category: found[0].id }
      }
      /** A bag says who it suits; that puts it under Women, Men or both (EC-343). */
      const addBag = async (title: string, suitable_for: string[], status?: ProductStatus) => {
        const added = await add(title, "bags", status)
        await setProductAttributesWorkflow(getContainer()).run({ input: { product_id: added.product, values: { suitable_for, material: "Jute" } } })
        return added
      }
      type Listed = { id: string; name: string; handle: string; product_count: number; in_menu: boolean; in_header?: boolean; shared?: boolean; suitable_for?: string | null; children: Listed[] }
      const shown = async () => (await api.get("/store/v1/shop-categories", store)).data.categories as Listed[]
      /** What the menus show: "Women" with its sub-categories. */
      const menu = async () => Object.fromEntries((await shown()).filter((c) => c.in_menu && !c.shared).map((c) => [c.name, c.children.filter((s) => s.in_menu).map((s) => s.name)]))
      const inAdmin = async (handle: string) => (await api.get("/admin/v1/shop-categories", admin)).data.categories.flatMap((c: Listed) => [c, ...c.children]).find((c: Listed) => c.handle === handle)

      it("shows a category only while shoppers can see a product in it or a sub-category", async () => {
        expect(await shown()).toEqual([])
        await addBag("Draft bag", ["Women"], ProductStatus.DRAFT)
        expect(await shown()).toEqual([])

        const { product } = await add("Hair oil", "hair-care")
        expect(await shown()).toEqual([expect.objectContaining({ name: "Hair and skin", product_count: 1, in_header: true, children: [expect.objectContaining({ handle: "hair-care", product_count: 1, in_menu: true })] })])

        // Fabrics is a level deeper: it counts for Ethnic wear. A bag for everyone is one product, in both.
        await add("Kasavu fabric", "fabrics")
        await addBag("Jute shopper", ["Women", "Men"])
        expect(await menu()).toEqual({ Women: ["Ethnic wear", "Bags"], Men: ["Bags"], "Hair and skin": ["Hair care"] })
        expect(Object.keys(await menu())).toEqual(["Women", "Men", "Hair and skin"])
        expect((await shown())[0].product_count).toBe(2)

        await getContainer().resolve(Modules.PRODUCT).updateProducts(product, { status: ProductStatus.DRAFT })
        expect(Object.keys(await menu())).toEqual(["Women", "Men"])
      })

      it("lets the admin hide and show a sub-category, keeping its products on sale", async () => {
        const { category } = await add("Face oil", "skin-care")
        await add("Hair oil", "hair-care")
        expect(await inAdmin("skin-care")).toMatchObject({ product_count: 1, hidden: false, live: true })
        expect(await inAdmin("footwear")).toMatchObject({ product_count: 0, live: false })

        const { data } = await api.post(`/admin/v1/shop-categories/${category}`, { shown: false }, admin)
        expect(data.category).toMatchObject({ hidden: true, live: false, name: "Skin care" })
        expect(await menu()).toEqual({ "Hair and skin": ["Hair care"] })
        // Still sent for the search filter and the footer (EC-339).
        expect((await shown())[0].children.find((c) => c.handle === "skin-care")).toMatchObject({ in_menu: false, product_count: 1 })
        expect((await api.get(`/store/v1/products?category_id=${category}`, store)).data.count).toBe(1)

        await api.post(`/admin/v1/shop-categories/${category}`, { shown: true }, admin)
        expect(await menu()).toEqual({ "Hair and skin": ["Hair care", "Skin care"] })
      })

      it("hides a main category with everything under it, and keeps its other settings", async () => {
        await add("Linen shirt", "mens-clothing")
        const { id } = await inAdmin("mens-wear")
        await api.post(`/admin/v1/shop-categories/${id}`, { shown: false }, admin)
        expect(await menu()).toEqual({})
        expect(await inAdmin("mens-clothing")).toMatchObject({ hidden: false, live: false })
        expect(await shown()).toEqual([expect.objectContaining({ in_menu: false, in_header: false, children: [expect.objectContaining({ in_menu: false })] })])

        await api.post(`/admin/v1/shop-categories/${id}`, { shown: true }, admin)
        expect(await menu()).toEqual({ Men: ["Clothing"] })
        const [after] = await getContainer().resolve(Modules.PRODUCT).listProductCategories({ id }, { select: ["metadata"] })
        expect(after.metadata).toMatchObject({ nav_rank: 2 })
      })

      it("follows the order of Medusa's Categories page (EC-349)", async () => {
        await add("Linen shirt", "mens-clothing")
        await add("Cotton dress", "womens-clothing")
        await add("Hair oil", "hair-care")
        expect(Object.keys(await menu())).toEqual(["Women", "Men", "Hair and skin"])
        const { id } = await inAdmin("hair-and-skin")
        await api.post(`/admin/product-categories/${id}`, { rank: 0 }, admin)
        expect(Object.keys(await menu())).toEqual(["Hair and skin", "Women", "Men"])
      })

      it("lists a shared category under Women and Men by who its products suit (EC-343)", async () => {
        const { category } = await addBag("Leather tote", ["Women"])
        expect(await menu()).toEqual({ Women: ["Bags"] })
        await addBag("Jute shopper", ["Women", "Men"])
        const { product } = await addBag("Messenger bag", ["Men"])
        await add("Linen shirt", "mens-clothing")

        const all = await shown()
        expect(all.map((c) => [c.name, c.product_count, c.shared, c.in_header, c.children.map((s) => [s.name, s.product_count, s.suitable_for])])).toEqual([
          ["Women", 2, false, true, [["Bags", 2, "Women"]]],
          ["Men", 3, false, true, [["Clothing", 1, null], ["Bags", 2, "Men"]]],
          ["Bags", 3, true, false, []],
        ])
        const list = async (qs: string) => (await api.get(`/store/v1/products?${qs}`, store)).data.products.map((p: { title: string }) => p.title).sort()
        const idOf = (name: string) => all.find((c) => c.name === name)!.id
        expect(await list(`category_id=${category}`)).toEqual(["Jute shopper", "Leather tote", "Messenger bag"])
        expect(await list(`category_id=${category}&attr[suitable_for]=Men`)).toEqual(["Jute shopper", "Messenger bag"])
        expect(await list(`category_id=${idOf("Women")}`)).toEqual(["Jute shopper", "Leather tote"])
        expect(await list(`category_id=${idOf("Men")}`)).toEqual(["Jute shopper", "Linen shirt", "Messenger bag"])
        expect(await list("q=men%20bag")).toEqual(["Jute shopper", "Messenger bag"])

        // A switch for each side (EC-348).
        const url = `/admin/v1/shop-categories/${category}`
        await api.post(url, { shown: false, suitable_for: "Women" }, admin)
        expect(await menu()).toEqual({ Men: ["Clothing", "Bags"] })
        await api.post(url, { shown: false, suitable_for: "Men" }, admin)
        expect(await menu()).toEqual({ Men: ["Clothing"] })
        await api.post(url, { shown: true, suitable_for: "Women" }, admin)
        expect(await menu()).toEqual({ Women: ["Bags"], Men: ["Clothing"] })
        expect((await api.post(url, { shown: true, suitable_for: "Dogs" }, admin).catch(fail)).status).toBe(400)
        expect((await api.post(`/admin/v1/shop-categories/${idOf("Men")}`, { shown: false, suitable_for: "Men" }, admin).catch(fail)).status).toBe(400)

        // Without a side, both.
        const { data } = await api.post(`/admin/v1/shop-categories/${category}`, { shown: false }, admin)
        expect(data.category).toMatchObject({ name: "Bags", shared: true, hidden: true, live: false, product_count: 3 })
        expect(await menu()).toEqual({ Men: ["Clothing"] })
        await api.post(`/admin/v1/shop-categories/${category}`, { shown: true }, admin)

        // Moved to women's clothing, it is no longer for men, whatever it said as a bag.
        const products = getContainer().resolve(Modules.PRODUCT)
        const [clothing] = await products.listProductCategories({ handle: "womens-clothing" })
        await products.updateProducts(product, { category_ids: [clothing.id] })
        expect(await list(`category_id=${idOf("Men")}`)).toEqual(["Jute shopper", "Linen shirt"])
        expect(await list("q=men%20bag")).toEqual(["Jute shopper"])
      })

      it("refuses shoppers, unknown fields and categories deeper than the menu", async () => {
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
