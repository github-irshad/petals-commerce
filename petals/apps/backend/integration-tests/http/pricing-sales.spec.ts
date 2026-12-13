import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules, ProductStatus } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createProductsWorkflow,
  createSalesChannelsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
} from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import { ensureDemoSeller } from "../../src/lib/demo-seller"
import { declare } from "../helpers/declaration"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let regionId: string
    let productId: string
    let variantId: string

    beforeEach(async () => {
      const container = getContainer()
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      await regionIndiaGst({ container })
      const { data: regions } = await query.graph({ entity: "region", fields: ["id"], filters: { name: "India" } })
      regionId = regions[0].id
      const { result: [channel] } = await createSalesChannelsWorkflow(container).run({ input: { salesChannelsData: [{ name: "Selected by Mike" }] } })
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

      // A live product (created published by an admin) at ₹2,490 with MRP ₹2,990.
      const { result: [p] } = await createProductsWorkflow(container).run({
        input: {
          additional_data: { seller_id: await ensureDemoSeller(container) },
          products: [
            {
              title: "Kasavu saree",
              status: ProductStatus.PUBLISHED,
              options: [{ title: "Size", values: ["Free"] }],
              variants: [{ title: "Free", options: { Size: "Free" }, manage_inventory: false, prices: [{ currency_code: "inr", amount: 2490 }] }],
              sales_channels: [{ id: channel.id }],
            },
          ],
        },
      })
      productId = p.id
      variantId = p.variants[0].id
      await declare(api, productId, admin, 2990)
    })

    const storePrice = async () => {
      const { data } = await api.get(`/store/products/${productId}?region_id=${regionId}&fields=*variants.calculated_price`, store)
      return data.product.variants[0].calculated_price
    }
    const listing = async () => (await api.get(`/admin/v1/products/${productId}/listing`, admin)).data.listing.status

    it("shows a sale price through the store API without sending the product back to review", async () => {
      expect((await storePrice()).calculated_amount).toBe(2490)
      const sale = await api.post(
        "/admin/price-lists",
        { title: "Onam sale", description: "Onam", type: "sale", status: "active", prices: [{ variant_id: variantId, currency_code: "inr", amount: 1990 }] },
        admin
      )
      expect(sale.status).toBe(200)
      const price = await storePrice()
      expect(price).toMatchObject({ calculated_amount: 1990, original_amount: 2490 })
      expect(price.calculated_price.price_list_type).toBe("sale")

      await new Promise((r) => setTimeout(r, 1500))
      expect(await listing()).toBe("live")
      // The seller's own price is still the base price.
      const decl = await api.get(`/admin/v1/products/${productId}/declaration`, admin)
      expect(decl.data.variants[0].price).toBe(2490)
    })

    it("refuses a sale price above the MRP, on create and on batch", async () => {
      const tooHigh = await api
        .post("/admin/price-lists", { title: "Bad", description: "x", type: "sale", status: "active", prices: [{ variant_id: variantId, currency_code: "inr", amount: 3500 }] }, admin)
        .catch(fail)
      expect(tooHigh.status).toBe(400)
      expect(tooHigh.data.message).toContain("above its MRP")

      const { data } = await api.post("/admin/price-lists", { title: "Sale", description: "x", type: "sale", status: "active" }, admin)
      const batch = await api
        .post(`/admin/price-lists/${data.price_list.id}/prices/batch`, { create: [{ variant_id: variantId, currency_code: "inr", amount: 3100 }] }, admin)
        .catch(fail)
      expect(batch.status).toBe(400)
    })

    it("applies a coupon code to a cart", async () => {
      await api.post(
        "/admin/promotions",
        {
          code: "WELCOME10",
          type: "standard",
          status: "active",
          application_method: { type: "percentage", target_type: "order", allocation: "across", value: 10, currency_code: "inr" },
        },
        admin
      )
      const { data: cart } = await api.post("/store/carts", { region_id: regionId, items: [{ variant_id: variantId, quantity: 1 }] }, store)
      const { data } = await api.post(`/store/carts/${cart.cart.id}/promotions`, { promo_codes: ["WELCOME10"] }, store)
      expect(data.cart.discount_total).toBeGreaterThan(0)
      expect(data.cart.promotions.map((p: { code: string }) => p.code)).toEqual(["WELCOME10"])
    })
  },
})
