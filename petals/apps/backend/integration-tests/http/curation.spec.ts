import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules, ProductStatus } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createInventoryLevelsWorkflow,
  createProductsWorkflow,
  createSalesChannelsWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
} from "@medusajs/medusa/core-flows"
import { ensureDemoSeller } from "../../src/lib/demo-seller"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let saree: { id: string; variants: { id: string }[] }
    let blouse: string
    let hidden: string

    beforeEach(async () => {
      const container = getContainer()
      const { result: [channel] } = await createSalesChannelsWorkflow(container).run({ input: { salesChannelsData: [{ name: "Selected by Mike" }] } })
      const { result: [other] } = await createSalesChannelsWorkflow(container).run({ input: { salesChannelsData: [{ name: "Other brand" }] } })
      const { result: [key] } = await createApiKeysWorkflow(container).run({
        input: { api_keys: [{ title: "SBM storefront", type: "publishable", created_by: "test" }] },
      })
      await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [channel.id] } })
      store = { headers: { "x-publishable-api-key": key.token } }

      const auth = container.resolve(Modules.AUTH)
      const adminUser = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      const identity = await auth.createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "mike@test.local" }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      admin = {
        headers: {
          authorization: `Bearer ${generateJwtToken(
            { actor_id: adminUser.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} },
            { secret: projectConfig.http.jwtSecret, expiresIn: "1h" }
          )}`,
        },
      }

      const sellerId = await ensureDemoSeller(container)
      const make = (title: string, channelId: string, manage = false) => ({
        title,
        status: ProductStatus.PUBLISHED,
        options: [{ title: "Size", values: ["S", "M"] }],
        variants: ["S", "M"].map((s) => ({ title: s, options: { Size: s }, manage_inventory: manage, prices: [{ currency_code: "inr", amount: 1990 }] })),
        sales_channels: [{ id: channelId }],
      })
      const { result } = await createProductsWorkflow(container).run({
        input: {
          additional_data: { seller_id: sellerId },
          products: [make("Kasavu saree", channel.id, true), make("Silk blouse", channel.id), make("Other brand top", other.id)],
        },
      })
      saree = result[0] as never
      blouse = result[1].id
      hidden = result[2].id

      // Stock: 2 of size S (low), 40 of size M.
      const { result: [loc] } = await createStockLocationsWorkflow(container).run({ input: { locations: [{ name: "Kochi" }] } })
      await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: loc.id, add: [channel.id] } })
      const { data: variants } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "product_variant",
        fields: ["id", "inventory_items.inventory_item_id"],
        filters: { id: saree.variants.map((v) => v.id) },
      })
      await createInventoryLevelsWorkflow(container).run({
        input: {
          inventory_levels: saree.variants.map((v, i) => ({
            inventory_item_id: variants.find((x) => x.id === v.id)!.inventory_items![0]!.inventory_item_id,
            location_id: loc.id,
            stocked_quantity: i === 0 ? 2 : 40,
          })),
        },
      })
    })

    it("lets the admin set every curation field and shows them on the product page", async () => {
      const before = await api.get(`/store/v1/products/${saree.id}/curation`, store)
      expect(before.data.curation).toMatchObject({ is_mikes_pick: false, returnable: true, ships_in_days: 3 })

      const saved = await api.post(
        `/admin/v1/products/${saree.id}/curation`,
        {
          is_mikes_pick: true,
          why_picked: "Handwoven in Balaramapuram; the zari stays bright wash after wash.",
          size_fit_note: "Free size. Blouse piece included.",
          size_guide: { columns: ["Size", "Length"], rows: [["Free", "6.3 m"]] },
          pairs_with_product_ids: [blouse, hidden],
          returnable: false,
          ships_in_days: 2,
        },
        admin
      )
      expect(saved.status).toBe(200)
      expect(saved.data.pairs_with.map((p: { id: string }) => p.id)).toEqual([blouse, hidden])

      const { data } = await api.get(`/store/v1/products/${saree.id}/curation`, store)
      expect(data.curation).toEqual({
        is_mikes_pick: true,
        why_picked: "Handwoven in Balaramapuram; the zari stays bright wash after wash.",
        size_fit_note: "Free size. Blouse piece included.",
        size_guide: { columns: ["Size", "Length"], rows: [["Free", "6.3 m"]] },
        returnable: false,
        ships_in_days: 2,
      })
      // Only products this storefront sells are shown.
      expect(data.pairs_with).toEqual([expect.objectContaining({ id: blouse, title: "Silk blouse", price: 1990 })])
      // No label details yet → null (the shop hides the section).
      expect(data.declaration).toBeNull()
      expect(data).toMatchObject({ layout: "standard", lab_report: null, best_before: null })
      await api.post(`/admin/v1/products/${saree.id}/declaration`, { generic_name: "Saree", country_of_origin: "IN", net_quantity: { value: 1, unit: "piece" }, warranty: "6 months on the zip" }, admin)
      const after = await api.get(`/store/v1/products/${saree.id}/curation`, store)
      expect(after.data.declaration).toMatchObject({ generic_name: "Saree", country_of_origin: "IN", net_quantity: { value: 1, unit: "piece" }, warranty: "6 months on the zip" })
      expect(Object.keys(after.data.declaration)).not.toContain("id")
      expect(data.seller).toEqual(expect.objectContaining({ name: expect.any(String) }))
      expect(data.low_stock).toEqual({ [saree.variants[0].id]: 2 })
    })

    it("refuses bad curation and hides products from other storefronts", async () => {
      const post = (body: object) => api.post(`/admin/v1/products/${saree.id}/curation`, body, admin).catch(fail)
      expect((await post({ why_picked: "x".repeat(161) })).status).toBe(400)
      expect((await post({ pairs_with_product_ids: [saree.id] })).status).toBe(400)
      expect((await post({ pairs_with_product_ids: [blouse, blouse] })).status).toBe(400)
      expect((await post({ pairs_with_product_ids: ["prod_01NOPE"] })).status).toBe(400)
      expect((await post({ size_guide: { columns: ["Size", "Bust"], rows: [["S"]] } })).status).toBe(400)
      expect((await post({ ships_in_days: 0 })).status).toBe(400)
      expect((await post({ seller_id: "x" })).status).toBe(400)

      expect((await api.get(`/store/v1/products/${hidden}/curation`, store).catch(fail)).status).toBe(404)
      // Admin only.
      expect((await api.post(`/admin/v1/products/${saree.id}/curation`, { is_mikes_pick: true }).catch(fail)).status).toBe(401)
    })
  },
})
