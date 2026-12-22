import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import sbmDeliveryOption from "../../src/migration-scripts/sbm-delivery-option"
import { SELLER_MODULE } from "../../src/modules/seller"

jest.setTimeout(3 * 60 * 1000)

type TaxLine = { code: string; rate: number }
type Cart = {
  id: string
  total: number
  items: { variant_id: string; tax_lines: TaxLine[] }[]
  shipping_methods: { amount: number; tax_lines: TaxLine[] }[]
}

// GST supply origin is each seller's state, not the marketplace's (#196).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let regionId: string
    let saree: string // Bengaluru seller, GST state KA
    let mundu: string // Kochi seller, GST state KL

    beforeEach(async () => {
      const container = getContainer()
      await regionIndiaGst({ container })
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmDeliveryRules({ container } as never)
      await sbmDeliveryOption({ container } as never)

      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: regions } = await query.graph({ entity: "region", fields: ["id"], filters: { name: "India" } })
      regionId = regions[0].id
      const { data: keys } = await query.graph({ entity: "api_key", fields: ["token", "sales_channels.id", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
      const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
      store = { headers: { "x-publishable-api-key": sbmKey.token } }
      const channel = sbmKey.sales_channels!.find((sc) => (sc as { brand_config?: unknown } | null)?.brand_config)!.id

      const sellers = container.resolve(SELLER_MODULE) as any
      const mk = async (handle: string, state: string, pincode: string) => {
        const s = await sellers.createSellers({ handle, display_name: handle, status: "approved", city: "x", state })
        await sellers.createSellerAddresses({ seller_id: s.id, type: "pickup", contact_name: "A", phone: "+919800000000", address_1: "1 Road", city: "x", state, pincode })
        return s.id as string
      }
      const blr = await mk("blr-looms", "KA", "560001")
      const kochi = await mk("kochi-craft", "KL", "682001")
      const make = async (seller: string, title: string) => {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            additional_data: { seller_id: seller },
            products: [{
              title,
              status: ProductStatus.PUBLISHED,
              options: [{ title: "Size", values: ["M"] }],
              variants: [{ title: "M", options: { Size: "M" }, weight: 400, manage_inventory: false, prices: [{ currency_code: "inr", amount: 1500 }] }],
              sales_channels: [{ id: channel }],
            }],
          },
        })
        return result[0].variants[0].id
      }
      saree = await make(blr, "Saree")
      mundu = await make(kochi, "Mundu")
    })

    const fields = "?fields=id,total,*items,*items.tax_lines,*shipping_methods,*shipping_methods.tax_lines"
    const codes = (lines: TaxLine[]) => lines.map((l) => `${l.code} ${l.rate}`).sort()

    async function bagTo(province: string, postal_code: string): Promise<Cart> {
      const { data: { cart } } = await api.post("/store/carts", { region_id: regionId }, store)
      for (const v of [saree, mundu]) await api.post(`/store/carts/${cart.id}/line-items`, { variant_id: v, quantity: 1 }, store)
      await api.post(`/store/carts/${cart.id}`, { shipping_address: { first_name: "Asha", address_1: "2 Main Rd", city: "x", province, postal_code, country_code: "in", phone: "9800000000" } }, store)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cart.id}`, store)
      await api.post(`/store/carts/${cart.id}/shipping-methods`, { option_id: opts.shipping_options[0].id }, store)
      return (await api.get(`/store/carts/${cart.id}${fields}`, store)).data.cart
    }
    const item = (cart: Cart, variant: string) => cart.items.find((i) => i.variant_id === variant)!

    it("a Karnataka seller charges CGST + SGST in Karnataka and IGST in Kerala", async () => {
      const ka = await bagTo("in-ka", "560034")
      expect(codes(item(ka, saree).tax_lines)).toEqual(["CGST 9", "SGST 9"])
      expect(codes(item(ka, mundu).tax_lines)).toEqual(["IGST 18"])

      const kl = await bagTo("in-kl", "682016")
      expect(codes(item(kl, saree).tax_lines)).toEqual(["IGST 18"])
      expect(codes(item(kl, mundu).tax_lines)).toEqual(["CGST 9", "SGST 9"])
      // Prices include GST: the state only changes how the tax is split.
      expect(kl.total - kl.shipping_methods[0].amount).toBe(3000)
    })

    it("splits the delivery charge by each seller's package", async () => {
      // To Bengaluru: BLR Looms local 400 g = ₹40, Kochi Craft national = ₹70.
      // Same-state share 40/110 of 18% → CGST + SGST 3.2727% each, IGST the rest.
      const cart = await bagTo("in-ka", "560034")
      expect(cart.shipping_methods[0].amount).toBe(110)
      const lines = cart.shipping_methods[0].tax_lines
      expect(codes(lines)).toEqual(["CGST 3.2727", "IGST 11.4546", "SGST 3.2727"])
      expect(lines.reduce((sum, l) => sum + l.rate, 0)).toBeCloseTo(18, 6)
    })
  },
})
