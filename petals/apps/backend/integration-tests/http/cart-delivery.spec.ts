import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import sbmDeliveryOption from "../../src/migration-scripts/sbm-delivery-option"
import { SELLER_MODULE } from "../../src/modules/seller"
import { BRAND_CONFIG_MODULE } from "../../src/modules/brand-config"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

// Cart delivery: one charge per seller package, summed (boards #40, #88, ADR-006).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let regionId: string
    let variants: Record<string, string>

    beforeEach(async () => {
      const container = getContainer()
      await regionIndiaGst({ container })
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmDeliveryRules({ container } as never)
      await sbmDeliveryOption({ container } as never)
      // Twice is harmless.
      await sbmDeliveryOption({ container } as never)

      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data: regions } = await query.graph({ entity: "region", fields: ["id"], filters: { name: "India" } })
      regionId = regions[0].id
      const { data: keys } = await query.graph({ entity: "api_key", fields: ["token", "sales_channels.id", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
      const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
      store = { headers: { "x-publishable-api-key": sbmKey.token } }
      const channel = sbmKey.sales_channels!.find((sc) => (sc as { brand_config?: unknown } | null)?.brand_config)!.id

      const sellers = container.resolve(SELLER_MODULE) as any
      const mk = async (handle: string, pincode: string) => {
        const s = await sellers.createSellers({ handle, display_name: handle, status: "approved", city: "x" })
        await sellers.createSellerAddresses({ seller_id: s.id, type: "pickup", contact_name: "A", phone: "+919800000000", address_1: "1 Road", city: "x", state: "KA", pincode })
        return s.id as string
      }
      const blr = await mk("blr-looms", "560001")
      const kochi = await mk("kochi-craft", "682001")
      const product = (title: string, weight: number) => ({
        title,
        status: ProductStatus.PUBLISHED,
        options: [{ title: "Size", values: ["M"] }],
        variants: [{ title: "M", options: { Size: "M" }, weight, manage_inventory: false, prices: [{ currency_code: "inr", amount: 1500 }] }],
        sales_channels: [{ id: channel }],
      })
      const made: Record<string, string> = {}
      for (const [seller, title, weight] of [[blr, "Saree", 600], [blr, "Stole", 300], [kochi, "Mundu", 400]] as const) {
        const { result } = await createProductsWorkflow(container).run({ input: { additional_data: { seller_id: seller }, products: [product(title, weight)] } })
        made[title] = result[0].variants[0].id
      }
      variants = made
    })

    it("charges each seller's package by zone and weight, and refuses PIN codes we don't deliver to", async () => {
      const {
        data: { cart },
      } = await api.post("/store/carts", { region_id: regionId }, store)
      for (const v of ["Saree", "Stole", "Mundu"]) await api.post(`/store/carts/${cart.id}/line-items`, { variant_id: variants[v], quantity: 1 }, store)

      // No address yet: the option has no price, and the breakdown says why.
      const before = await api.get(`/store/v1/carts/${cart.id}/delivery`, store)
      expect(before.data.delivery).toMatchObject({ deliverable: false, reason: "no_address", total: 0 })

      // Deliver to Bengaluru. BLR Looms: local, 900 g → 2 slabs = 40 + 15. Kochi Craft: national, 400 g = 70.
      await api.post(`/store/carts/${cart.id}`, { shipping_address: { first_name: "Asha", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, store)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cart.id}`, store)
      expect(opts.shipping_options).toHaveLength(1)
      expect(opts.shipping_options[0]).toMatchObject({ name: "Standard delivery", price_type: "calculated" })
      const optionId = opts.shipping_options[0].id
      const calc = await api.post(`/store/shipping-options/${optionId}/calculate`, { cart_id: cart.id, data: { amount: 1 } }, store)
      expect(calc.data.shipping_option.amount).toBe(125)

      const breakdown = (await api.get(`/store/v1/carts/${cart.id}/delivery`, store)).data.delivery
      expect(breakdown).toMatchObject({ deliverable: true, total: 125, pincode: "560034" })
      expect(breakdown.packages.map((p: any) => [p.seller_name, p.zone, p.amount, p.line_item_ids.length])).toEqual(
        expect.arrayContaining([["blr-looms", "local", 55, 2], ["kochi-craft", "national", 70, 1]])
      )
      expect(breakdown.packages[0].arrives_from).toMatch(/^\d{4}-\d{2}-\d{2}$/)

      // Choosing it: what the shopper sends with the method is ignored.
      const withMethod = await api.post(`/store/carts/${cart.id}/shipping-methods`, { option_id: optionId, data: { amount: 1, total: 0 } }, store)
      expect(withMethod.data.cart.shipping_total).toBe(125)

      // More items reprice the method: 3 Mundu = 1.2 kg → 3 national slabs = 70 + 2 × 25.
      await api.post(`/store/carts/${cart.id}/line-items`, { variant_id: variants["Mundu"], quantity: 2 }, store)
      expect((await api.get(`/store/carts/${cart.id}`, store)).data.cart.shipping_total).toBe(55 + 120)

      // A blocked PIN code: no price, and the method drops off the cart.
      const brands = getContainer().resolve(BRAND_CONFIG_MODULE) as any
      const [brand] = await brands.listBrandConfigs({ handle: "selected-by-mike" })
      await brands.updateBrandConfigs({ id: brand.id, shipping_rules: { ...brand.shipping_rules, blocked_prefixes: ["744"] } })
      const moved = await api.post(`/store/carts/${cart.id}`, { shipping_address: { postal_code: "744101", province: "in-an" } }, store)
      expect(moved.data.cart.shipping_methods).toHaveLength(0)
      expect((await api.get(`/store/v1/carts/${cart.id}/delivery`, store)).data.delivery).toMatchObject({ deliverable: false, reason: "not_serviced", total: 0 })
      expect((await api.post(`/store/carts/${cart.id}/shipping-methods`, { option_id: optionId }, store).catch(fail)).status).toBe(400)
    })

    it("shows a shopper's bag only to them", async () => {
      const {
        data: { cart },
      } = await api.post("/store/carts", { region_id: regionId }, store)
      const carts = getContainer().resolve(Modules.CART)
      await carts.updateCarts(cart.id, { customer_id: "cus_someone" })
      expect((await api.get(`/store/v1/carts/${cart.id}/delivery`, store).catch(fail)).status).toBe(404)
      expect((await api.get(`/store/v1/carts/cart_nope/delivery`, store).catch(fail)).status).toBe(404)
    })
  },
})
