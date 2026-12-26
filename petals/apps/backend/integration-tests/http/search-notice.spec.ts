import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow, createSalesChannelsWorkflow } from "@medusajs/medusa/core-flows"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import { ensureDemoSeller } from "../../src/lib/demo-seller"
import { changedProductPages, notifySearchEngines, shopAddress } from "../../src/lib/search-notice"

jest.setTimeout(3 * 60 * 1000)

medusaIntegrationTestRunner({
  testSuite: ({ getContainer }) => {
    const hourAgo = () => new Date(Date.now() - 3600_000)
    const shop = shopAddress("https://selectedbymike.in/in")

    it("names only changed products a shopper can see, and only for the brand's own domain (#59)", async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      const { data: channels } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "sales_channel", fields: ["id", "brand_config.id"] })
      const channel = channels.find((c) => (c as { brand_config?: unknown }).brand_config)!.id
      const { result: [other] } = await createSalesChannelsWorkflow(container).run({ input: { salesChannelsData: [{ name: "Other brand" }] } })
      const p = (title: string, status: ProductStatus, sc: string) => ({
        title,
        status,
        options: [{ title: "Size", values: ["M"] }],
        variants: [{ title: "M", options: { Size: "M" }, manage_inventory: false, prices: [{ currency_code: "inr", amount: 900 }] }],
        sales_channels: [{ id: sc }],
      })
      const seller = await ensureDemoSeller(container)
      const { result: products } = await createProductsWorkflow(container).run({
        input: {
          additional_data: { seller_id: seller },
          products: [p("Linen kurta", ProductStatus.PUBLISHED, channel), p("Secret draft", ProductStatus.DRAFT, channel), p("Other brand bag", ProductStatus.PUBLISHED, other.id), p("Old kurta", ProductStatus.PUBLISHED, channel)],
        },
      })
      const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await knex("product").where({ id: products.find((x) => x.title === "Old kurta")!.id }).update({ updated_at: new Date(Date.now() - 86400_000) })

      const pages = ["https://selectedbymike.in/in/products/linen-kurta"]
      expect(await changedProductPages(container, hourAgo(), shop)).toEqual(pages)
      // Staging, or an address that isn't a brand's
      expect(await changedProductPages(container, hourAgo(), shopAddress("https://staging.selectedbymike.in/in"))).toEqual([])
      expect(await changedProductPages(container, hourAgo(), null)).toEqual([])

      // A service that fails doesn't stop the next one
      const before = process.env.STOREFRONT_URL
      process.env.STOREFRONT_URL = "https://selectedbymike.in/in"
      try {
        const got: string[][] = []
        const sent = await notifySearchEngines(container, hourAgo(), [
          { name: "broken", submit: async () => Promise.reject(new Error("down")) },
          { name: "works", submit: async (_origin, urls) => void got.push(urls) },
        ])
        expect(sent).toBe(1)
        expect(got).toEqual([pages])
        // Nothing set up: nothing is even looked up
        expect(await notifySearchEngines(container, hourAgo())).toBe(0)
      } finally {
        if (before === undefined) delete process.env.STOREFRONT_URL
        else process.env.STOREFRONT_URL = before
      }

      // A paused seller's products are never named
      await knex("seller").where({ id: seller }).update({ status: "paused" })
      expect(await changedProductPages(container, hourAgo(), shop)).toEqual([])
    })
  },
})
