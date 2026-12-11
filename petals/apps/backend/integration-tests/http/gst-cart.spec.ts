import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createProductsWorkflow,
  createSalesChannelsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
} from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import { ensureDemoSeller } from "../../src/lib/demo-seller"

jest.setTimeout(3 * 60 * 1000)

type TaxLine = { code: string; rate: number }
type CartItem = { variant_id: string; tax_lines: TaxLine[] }

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let headers: { headers: Record<string, string> }
    let regionId: string
    let cheapKurtaVariantId: string
    let jacketVariantId: string

    beforeEach(async () => {
      const container = getContainer()
      const query = container.resolve(ContainerRegistrationKeys.QUERY)

      await regionIndiaGst({ container })

      const { data: regions } = await query.graph({
        entity: "region",
        fields: ["id"],
        filters: { name: "India" },
      })
      regionId = regions[0].id

      const { data: types } = await query.graph({
        entity: "product_type",
        fields: ["id"],
        filters: { value: "Apparel" },
      })

      const {
        result: [channel],
      } = await createSalesChannelsWorkflow(container).run({
        input: { salesChannelsData: [{ name: "Selected by Mike" }] },
      })
      const {
        result: [key],
      } = await createApiKeysWorkflow(container).run({
        input: {
          api_keys: [{ title: "SBM storefront", type: "publishable", created_by: "test" }],
        },
      })
      await linkSalesChannelsToApiKeyWorkflow(container).run({
        input: { id: key.id, add: [channel.id] },
      })
      headers = { headers: { "x-publishable-api-key": key.token } }

      const { result: products } = await createProductsWorkflow(container).run({
        input: {
          additional_data: { seller_id: await ensureDemoSeller(container) },
          products: [
            {
              title: "Cotton kurta",
              status: ProductStatus.PUBLISHED,
              type_id: types[0].id,
              options: [{ title: "Size", values: ["M"] }],
              variants: [
                {
                  title: "M",
                  options: { Size: "M" },
                  manage_inventory: false,
                  prices: [{ currency_code: "inr", amount: 2100 }],
                },
              ],
              sales_channels: [{ id: channel.id }],
            },
            {
              title: "Wool jacket",
              status: ProductStatus.PUBLISHED,
              type_id: types[0].id,
              options: [{ title: "Size", values: ["M"] }],
              variants: [
                {
                  title: "M",
                  options: { Size: "M" },
                  manage_inventory: false,
                  prices: [{ currency_code: "inr", amount: 4720 }],
                },
              ],
              sales_channels: [{ id: channel.id }],
            },
          ],
        },
      })
      cheapKurtaVariantId = products[0].variants[0].id
      jacketVariantId = products[1].variants[0].id
    })

    const cartFields = "?fields=id,total,tax_total,*items,*items.tax_lines"

    async function cartFor(variantId: string, province: string) {
      const created = await api.post(
        "/store/carts",
        {
          region_id: regionId,
          shipping_address: { country_code: "in", province },
        },
        headers
      )
      const cartId = created.data.cart.id
      await api.post(
        `/store/carts/${cartId}/line-items`,
        { variant_id: variantId, quantity: 1 },
        headers
      )
      const { data } = await api.get(`/store/carts/${cartId}${cartFields}`, headers)
      return data.cart as { total: number; tax_total: number; items: CartItem[] }
    }

    const codes = (item: CartItem) =>
      item.tax_lines.map((l) => `${l.code} ${l.rate}`).sort()

    it("charges 5% as CGST + SGST on apparel up to ₹2,500 delivered in Kerala", async () => {
      const cart = await cartFor(cheapKurtaVariantId, "in-kl")

      expect(codes(cart.items[0])).toEqual(["CGST 2.5", "SGST 2.5"])
      // Prices include GST: the shopper pays ₹2,100, of which ₹100 is tax.
      expect(cart.total).toEqual(2100)
      expect(cart.tax_total).toBeCloseTo(100, 2)
    })

    it("charges IGST when delivered to another state", async () => {
      const cart = await cartFor(cheapKurtaVariantId, "in-mh")

      expect(codes(cart.items[0])).toEqual(["IGST 5"])
      expect(cart.total).toEqual(2100)
    })

    it("charges 18% on apparel above ₹2,500", async () => {
      const cart = await cartFor(jacketVariantId, "in-mh")

      expect(codes(cart.items[0])).toEqual(["IGST 18"])
      expect(cart.total).toEqual(4720)
      expect(cart.tax_total).toBeCloseTo(720, 2)
    })
  },
})
