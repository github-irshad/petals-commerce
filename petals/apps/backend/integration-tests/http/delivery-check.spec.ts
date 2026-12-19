import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import { arrivalWindow } from "../../src/lib/delivery/dates"
import { SELLER_MODULE } from "../../src/modules/seller"
import { BRAND_CONFIG_MODULE } from "../../src/modules/brand-config"
import { saveProductCurationWorkflow } from "../../src/workflows/product-curation"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

// Pincode check on the product page (board #87).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let ids: Record<string, string>

    beforeEach(async () => {
      const container = getContainer()
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmDeliveryRules({ container } as never)
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: keys } = await query.graph({ entity: "api_key", fields: ["token", "sales_channels.id", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
      const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
      store = { headers: { "x-publishable-api-key": sbmKey.token } }
      const channel = sbmKey.sales_channels!.find((sc) => (sc as { brand_config?: unknown } | null)?.brand_config)!.id

      // A Bengaluru seller with a pickup address.
      const sellers = container.resolve(SELLER_MODULE) as any
      const seller = await sellers.createSellers({ handle: "blr-looms", display_name: "BLR Looms", status: "approved", city: "Bengaluru" })
      await sellers.createSellerAddresses({ seller_id: seller.id, type: "pickup", contact_name: "Asha", phone: "+919800000000", address_1: "1 MG Road", city: "Bengaluru", state: "KA", pincode: "560001" })

      const p = (title: string, weight: number, status = ProductStatus.PUBLISHED) => ({
        title,
        status,
        options: [{ title: "Size", values: ["M", "L"] }],
        variants: [
          { title: "M", options: { Size: "M" }, weight, manage_inventory: false, prices: [{ currency_code: "inr", amount: 1500 }] },
          { title: "L", options: { Size: "L" }, weight: weight + 100, manage_inventory: false, prices: [{ currency_code: "inr", amount: 1500 }] },
        ],
        sales_channels: [{ id: channel }],
      })
      const { result } = await createProductsWorkflow(container).run({
        input: { additional_data: { seller_id: seller.id }, products: [p("Cotton saree", 600), p("Draft dupatta", 200, ProductStatus.DRAFT)] },
      })
      ids = Object.fromEntries(result.map((r) => [r.title, r.id]))
      await saveProductCurationWorkflow(container).run({ input: { product_id: ids["Cotton saree"], curation: { ships_in_days: 2 } } as never })
    })

    it("says whether a product reaches a PIN code and between which dates", async () => {
      const url = (pin: string, id = ids["Cotton saree"]) => `/store/v1/products/${id}/delivery?pincode=${pin}`

      // Bengaluru → Bengaluru: local, 1–2 transit days after 2 days to dispatch
      const local = await api.get(url("560034"), store)
      expect(local.data).toEqual({ pincode: "560034", deliverable: true, ...arrivalWindow(2, 1, 2) })
      // → Guwahati: special area, 5–9 days
      expect((await api.get(url("781001"), store)).data).toMatchObject({ deliverable: true, ...arrivalWindow(2, 5, 9) })

      // Admin blocks Andaman: not deliverable
      const brands = getContainer().resolve(BRAND_CONFIG_MODULE) as any
      const [brand] = await brands.listBrandConfigs({ handle: "selected-by-mike" })
      await brands.updateBrandConfigs({ id: brand.id, shipping_rules: { ...brand.shipping_rules, blocked_prefixes: ["744"] } })
      expect((await api.get(url("744101"), store)).data).toEqual({ pincode: "744101", deliverable: false, reason: "not_serviced" })

      // Bad PIN codes, drafts and unknown products are refused
      expect((await api.get(url("12345"), store).catch(fail)).status).toBe(400)
      expect((await api.get(url("900001"), store).catch(fail)).status).toBe(400)
      expect((await api.get(`${url("560034")}&x=1`, store).catch(fail)).status).toBe(400)
      expect((await api.get(url("560034", ids["Draft dupatta"]), store).catch(fail)).status).toBe(404)
      expect((await api.get(url("560034", "prod_nope"), store).catch(fail)).status).toBe(404)
      expect((await api.get(url("560034")).catch(fail)).status).toBe(400) // no publishable key
    })
  },
})
