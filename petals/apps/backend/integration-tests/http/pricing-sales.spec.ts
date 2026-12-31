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
import { recordPriceHistory } from "../../src/lib/price-history"
import { PRICE_HISTORY_MODULE } from "../../src/modules/price-history"
import type PriceHistoryModuleService from "../../src/modules/price-history/service"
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

    describe("the old price next to a sale price (#280)", () => {
      const DAY = 86_400_000
      const history = () => getContainer().resolve(PRICE_HISTORY_MODULE) as PriceHistoryModuleService
      const daysAgo = (n: number) => new Date(Date.now() - n * DAY)
      /** Rewrites the past: [amount, on sale, from, to] in days ago; the last row is the open one. */
      const past = async (...rows: [number, boolean, number, number | null][]) => {
        await recordPriceHistory(getContainer())
        const old = await history().listPricePeriods({ variant_id: variantId })
        await history().deletePricePeriods(old.map((r) => r.id))
        await history().createPricePeriods(rows.map(([amount, on_sale, from, to]) => ({ variant_id: variantId, amount, on_sale, from_at: daysAgo(from), to_at: to === null ? null : daysAgo(to) })) as never)
      }
      const sale = async (amount: number, extra = {}) =>
        (await api.post("/admin/price-lists", { title: "Sale", description: "x", type: "sale", status: "active", prices: [{ variant_id: variantId, currency_code: "inr", amount }], ...extra }, admin)).data.price_list.id as string
      const shown = async () => {
        await recordPriceHistory(getContainer())
        const [page, list, onSale] = await Promise.all([
          api.get(`/store/v1/products/${productId}/curation`, store),
          api.get("/store/v1/products", store),
          api.get("/store/v1/products?on_sale=true", store),
        ])
        const card = list.data.products.find((p: { id: string }) => p.id === productId)
        return { page: page.data.was_prices[variantId] ?? null, price: card.price, was: card.original_price, on_sale: onSale.data.count }
      }

      it("is the lowest price of the last 30 days, not a price raised before the sale", async () => {
        await past([2200, false, 90, 10], [2490, false, 10, null])
        await sale(1990)
        expect(await shown()).toEqual({ page: { price: 1990, was: 2200 }, price: 1990, was: 2200, on_sale: 1 })
      })

      it("shows no old price and no sale label when a recent sale was as low", async () => {
        await past([2490, false, 90, 20], [1990, true, 20, 15], [2490, false, 15, null])
        await sale(1990)
        expect(await shown()).toEqual({ page: null, price: 1990, was: null, on_sale: 0 })
      })

      it("writes down each change, and a sale's end", async () => {
        const id = await sale(1990)
        await recordPriceHistory(getContainer())
        await api.delete(`/admin/price-lists/${id}`, admin)
        await recordPriceHistory(getContainer())
        const rows = await history().listPricePeriods({ variant_id: variantId }, { order: { from_at: "ASC" } })
        expect(rows.map((r) => [Number(r.amount), r.on_sale, !r.to_at])).toEqual([[2490, false, false], [1990, true, false], [2490, false, true]])
      })

      it("starts a sale by its date, and shows nothing old for a product that was never sold before it", async () => {
        const tomorrow = new Date(Date.now() + DAY)
        await sale(1990, { starts_at: tomorrow.toISOString() })
        expect(await recordPriceHistory(getContainer(), new Date(tomorrow.getTime() - 1000))).toBe(0)
        expect(await recordPriceHistory(getContainer(), new Date(tomorrow.getTime() + 1000))).toBe(2)
        const [open] = await history().listPricePeriods({ variant_id: variantId, to_at: null } as never)
        expect([Number(open.amount), Number(open.prior_amount)]).toEqual([1990, 2490])

        await history().deletePricePeriods((await history().listPricePeriods({ variant_id: variantId })).map((r) => r.id))
        await sale(1890)
        expect(await shown()).toEqual({ page: null, price: 1890, was: null, on_sale: 0 })
      })

      it("closes the price while the product is off the shop", async () => {
        await recordPriceHistory(getContainer())
        await api.post(`/admin/v1/products/${productId}/listing/deactivate`, { reason: "Test" }, admin).catch(fail)
        await getContainer().resolve(Modules.PRODUCT).updateProducts(productId, { status: ProductStatus.DRAFT })
        await recordPriceHistory(getContainer())
        expect(await history().listPricePeriods({ variant_id: variantId, to_at: null } as never)).toEqual([])
      })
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
