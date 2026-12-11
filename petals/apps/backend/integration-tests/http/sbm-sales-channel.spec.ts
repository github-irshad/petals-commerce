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
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import { SBM } from "../../src/lib/sbm-channel"

jest.setTimeout(3 * 60 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let sbmHeaders: { headers: Record<string, string> }
    let otherHeaders: { headers: Record<string, string> }
    let regionId: string

    beforeEach(async () => {
      const container = getContainer()
      const query = container.resolve(ContainerRegistrationKeys.QUERY)

      await regionIndiaGst({ container })
      await salesChannelSbm({ container })
      // Running it twice must not create duplicates.
      await salesChannelSbm({ container })

      const { data: keys } = await query.graph({
        entity: "api_key",
        fields: ["token", "sales_channels.id"],
        filters: { title: SBM.publishableKeyTitle },
      })
      expect(keys).toHaveLength(1)
      const sbmChannelId = keys[0].sales_channels![0]!.id
      sbmHeaders = { headers: { "x-publishable-api-key": keys[0].token } }

      const { data: regions } = await query.graph({
        entity: "region",
        fields: ["id"],
        filters: { name: "India" },
      })
      regionId = regions[0].id

      // A second brand on the same engine.
      const {
        result: [otherChannel],
      } = await createSalesChannelsWorkflow(container).run({
        input: { salesChannelsData: [{ name: "Other brand" }] },
      })
      const {
        result: [otherKey],
      } = await createApiKeysWorkflow(container).run({
        input: { api_keys: [{ title: "Other brand", type: "publishable", created_by: "test" }] },
      })
      await linkSalesChannelsToApiKeyWorkflow(container).run({
        input: { id: otherKey.id, add: [otherChannel.id] },
      })
      otherHeaders = { headers: { "x-publishable-api-key": otherKey.token } }

      const { data: profiles } = await query.graph({
        entity: "shipping_profile",
        fields: ["id"],
        filters: { type: "default" },
      })

      const product = (title: string, channelId: string) => ({
        title,
        status: ProductStatus.PUBLISHED,
        shipping_profile_id: profiles[0].id,
        options: [{ title: "Size", values: ["M"] }],
        variants: [
          {
            title: "M",
            options: { Size: "M" },
            manage_inventory: false,
            prices: [{ currency_code: "inr", amount: 1500 }],
          },
        ],
        sales_channels: [{ id: channelId }],
      })
      await createProductsWorkflow(container).run({
        input: {
          additional_data: { seller_id: await ensureDemoSeller(container) },
          products: [
            product("Linen shirt (SBM)", sbmChannelId),
            product("Desk lamp (other brand)", otherChannel.id),
          ],
        },
      })
    })

    it("shows each brand's key only its own products", async () => {
      const sbm = await api.get("/store/products?fields=title", sbmHeaders)
      const other = await api.get("/store/products?fields=title", otherHeaders)

      expect(sbm.data.products.map((p: { title: string }) => p.title)).toEqual([
        "Linen shirt (SBM)",
      ])
      expect(other.data.products.map((p: { title: string }) => p.title)).toEqual([
        "Desk lamp (other brand)",
      ])
    })

    it("offers standard delivery for an India address on the SBM channel", async () => {
      const products = await api.get("/store/products?fields=variants.id", sbmHeaders)
      const variantId = products.data.products[0].variants[0].id

      const {
        data: { cart },
      } = await api.post(
        "/store/carts",
        {
          region_id: regionId,
          shipping_address: { country_code: "in", province: "in-mh", postal_code: "400001" },
        },
        sbmHeaders
      )
      await api.post(
        `/store/carts/${cart.id}/line-items`,
        { variant_id: variantId, quantity: 1 },
        sbmHeaders
      )
      const options = await api.get(`/store/shipping-options?cart_id=${cart.id}`, sbmHeaders)

      expect(
        options.data.shipping_options.map((o: { name: string; amount: number }) => [o.name, o.amount])
      ).toEqual([[SBM.standardShipping.name, SBM.standardShipping.amount]])
    })
  },
})
