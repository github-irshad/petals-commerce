import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow, createSalesChannelsWorkflow } from "@medusajs/medusa/core-flows"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmCatalogueStructure from "../../src/migration-scripts/sbm-catalogue-structure"
import { recordPriceHistory } from "../../src/lib/price-history"
import { ensureDemoSeller } from "../../src/lib/demo-seller"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let cats: Record<string, string>
    let ids: Record<string, string>

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmCatalogueStructure({ container } as never)
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: keys } = await query.graph({ entity: "api_key", fields: ["token", "sales_channels.id", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
      const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
      store = { headers: { "x-publishable-api-key": sbmKey.token } }
      const channel = sbmKey.sales_channels!.find((sc) => (sc as { brand_config?: unknown } | null)?.brand_config)!.id
      const { result: [otherChannel] } = await createSalesChannelsWorkflow(container).run({ input: { salesChannelsData: [{ name: "Other brand" }] } })

      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "mike@test.local" }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      admin = {
        headers: {
          authorization: `Bearer ${generateJwtToken(
            { actor_id: adminUser.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} },
            { secret: projectConfig.http.jwtSecret, expiresIn: "1h" }
          )}`,
        },
      }

      const categories = await container.resolve(Modules.PRODUCT).listProductCategories({ handle: ["womens-clothing", "fabrics", "womens-ethnic-wear", "skin-care"] })
      cats = Object.fromEntries(categories.map((c) => [c.handle, c.id]))
      const p = (title: string, category: string, price: number, sizes: string[], opts: { status?: ProductStatus; channel?: string } = {}) => ({
        title,
        status: opts.status ?? ProductStatus.PUBLISHED,
        categories: [{ id: cats[category] }],
        options: [{ title: "Size", values: sizes }],
        variants: sizes.map((s, i) => ({ title: s, options: { Size: s }, manage_inventory: false, prices: [{ currency_code: "inr", amount: price + i * 100 }] })),
        sales_channels: [{ id: opts.channel ?? channel }],
      })
      const { result } = await createProductsWorkflow(container).run({
        input: {
          additional_data: { seller_id: await ensureDemoSeller(container) },
          products: [
            p("Linen kurta", "womens-clothing", 1800, ["S", "M"]),
            p("Cotton kurta", "womens-clothing", 900, ["L"]),
            p("Kasavu fabric", "fabrics", 2400, ["2.5 m"]),
            p("Face oil", "skin-care", 1450, ["30 ml"]),
            p("Draft kurta", "womens-clothing", 500, ["S"], { status: ProductStatus.DRAFT }),
            p("Other brand kurta", "womens-clothing", 700, ["S"], { channel: otherChannel.id }),
          ],
        },
      })
      ids = Object.fromEntries(result.map((r) => [r.title, r.id]))
    })

    const list = async (qs: string) => (await api.get(`/store/v1/products${qs}`, store)).data
    const titles = (d: { products: { title: string }[] }) => d.products.map((x) => x.title)

    it("lists only this shop's published products, with prices, paging and sorting", async () => {
      const all = await list("?sort=price_asc")
      expect(titles(all)).toEqual(["Cotton kurta", "Face oil", "Linen kurta", "Kasavu fabric"])
      expect(all.count).toBe(4)
      expect(all.products[2]).toEqual(expect.objectContaining({ title: "Linen kurta", price: 1800, original_price: null, is_mikes_pick: false, category: "Clothing", why_picked: null, hover_image: null }))

      const page = await list("?sort=price_desc&limit=2&offset=1")
      expect(titles(page)).toEqual(["Linen kurta", "Face oil"])
      expect(page.count).toBe(4)

      // A category includes its sub-categories (fabrics sits under ethnic wear).
      expect(titles(await list(`?category_id=${cats["womens-ethnic-wear"]}`))).toEqual(["Kasavu fabric"])
      expect(titles(await list(`?category_id=${cats["womens-clothing"]}&sort=price_asc`))).toEqual(["Cotton kurta", "Linen kurta"])
      expect(titles(await list("?q=KURTA&sort=price_asc"))).toEqual(["Cotton kurta", "Linen kurta"])
      expect(titles(await list("?min_price=1000&max_price=2000&sort=price_asc"))).toEqual(["Face oil", "Linen kurta"])
    })

    it("filters by size within a category, Mike's picks and sales", async () => {
      expect(titles(await list(`?category_id=${cats["womens-clothing"]}&attr[size]=M`))).toEqual(["Linen kurta"])
      expect(titles(await list(`?category_id=${cats["womens-clothing"]}&attr[size]=M&attr[size]=L&sort=price_asc`))).toEqual(["Cotton kurta", "Linen kurta"])

      // Stored attribute values (multi-select), not product options.
      await api.post(`/admin/v1/products/${ids["Face oil"]}/attributes`, { values: { skin_type: ["Dry", "Normal"], key_ingredients: "Saffron" } }, admin)
      expect(titles(await list(`?category_id=${cats["skin-care"]}&attr[skin_type]=Dry`))).toEqual(["Face oil"])
      expect(titles(await list(`?category_id=${cats["skin-care"]}&attr[skin_type]=Oily`))).toEqual([])

      await api.post(`/admin/v1/products/${ids["Face oil"]}/curation`, { is_mikes_pick: true, why_picked: "Saffron that actually works." }, admin)
      expect(titles(await list("?mikes_pick=true"))).toEqual(["Face oil"])
      expect((await list("?mikes_pick=true")).products[0].why_picked).toBe("Saffron that actually works.")
      expect((await list("")).products[0].title).toBe("Face oil") // featured: Mike's picks first

      const { data: v } = await api.get(`/admin/products/${ids["Kasavu fabric"]}?fields=variants.id`, admin)
      await api.post(
        "/admin/price-lists",
        { title: "Onam", description: "Onam", type: "sale", status: "active", prices: [{ variant_id: v.product.variants[0].id, currency_code: "inr", amount: 1900 }] },
        admin
      )
      // Written down by a subscriber (#280), so it can take a moment.
      await recordPriceHistory(getContainer())
      const sale = await list("?on_sale=true")
      expect(sale.products).toEqual([expect.objectContaining({ title: "Kasavu fabric", price: 1900, original_price: 2400 })])
      expect(titles(await list("?max_price=2000&sort=price_asc"))).toContain("Kasavu fabric")
    })

    it("searches every word in the name, texts and categories, and forgives a typing mistake (EC-337)", async () => {
      const find = async (q: string, more = "") => titles(await list(`?q=${encodeURIComponent(q)}${more}`))
      expect((await find("kurta linen"))).toEqual(["Linen kurta"])
      expect((await find("kurtas for women", "&sort=price_asc"))).toEqual(["Cotton kurta", "Linen kurta"])
      expect(await find("skin care")).toEqual(["Face oil"])
      expect(await find("men")).toEqual([]) // not "women"
      expect(await find("skin")).toEqual(["Face oil"])
      expect(await find("hair")).toEqual([]) // not everything in "Hair and skin"
      expect(await find("kurta saree")).toEqual([])

      expect(await find("lnien")).toEqual(["Linen kurta"])
      expect(await find("kutra", "&sort=price_asc")).toEqual(["Cotton kurta", "Linen kurta"])
      // The mistake is judged against the whole shop, so a filter that leaves nothing stays empty.
      expect(await find("kutra", `&category_id=${cats["skin-care"]}`)).toEqual([])
      expect(await find("trousers")).toEqual([])

      // In the name comes before only mentioned, also before Mike's picks.
      await getContainer().resolve(Modules.PRODUCT).updateProducts(ids["Face oil"], { description: "Keep it off your linen kurta." })
      await api.post(`/admin/v1/products/${ids["Face oil"]}/curation`, { is_mikes_pick: true }, admin)
      expect(await find("linen")).toEqual(["Linen kurta", "Face oil"])
      expect(await find("linen", "&sort=price_asc")).toEqual(["Face oil", "Linen kurta"])
    })

    it("refuses bad filters", async () => {
      const get = (qs: string) => api.get(`/store/v1/products${qs}`, store).catch(fail)
      expect((await get("?attr[size]=M")).status).toBe(400) // needs a category
      expect((await get(`?category_id=${cats["womens-clothing"]}&attr[skin_type]=Dry`)).status).toBe(400)
      expect((await get("?limit=500")).status).toBe(400)
      expect((await get("?sort=random")).status).toBe(400)
      expect((await get("?q=%25%25")).data.products).toEqual([]) // % is literal, not a wildcard
      expect((await get("?category_id=pcat_NOPE")).status).toBe(404)
      expect((await get("?foo=1")).status).toBe(400)
    })
  },
})
