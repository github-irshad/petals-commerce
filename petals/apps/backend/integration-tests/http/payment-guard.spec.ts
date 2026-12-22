import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import sbmDeliveryOption from "../../src/migration-scripts/sbm-delivery-option"
import { ensureDemoSeller } from "../../src/lib/demo-seller"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

// No unpaid orders outside development and tests (#176).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let regionId: string
    let variantId: string
    const before = process.env.MANUAL_PAYMENTS

    beforeEach(async () => {
      const container = getContainer()
      await regionIndiaGst({ container })
      await salesChannelSbm({ container } as never)
      await sbmBrandConfig({ container } as never)
      await sbmDeliveryRules({ container } as never)
      await sbmDeliveryOption({ container } as never)
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      regionId = (await query.graph({ entity: "region", fields: ["id"], filters: { name: "India" } })).data[0].id
      const { data: keys } = await query.graph({ entity: "api_key", fields: ["token", "sales_channels.id", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
      const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
      store = { headers: { "x-publishable-api-key": sbmKey.token } }
      const channel = sbmKey.sales_channels!.find((sc) => (sc as { brand_config?: unknown } | null)?.brand_config)!.id
      const { result } = await createProductsWorkflow(container).run({
        input: {
          additional_data: { seller_id: await ensureDemoSeller(container) },
          products: [{ title: "Stole", status: ProductStatus.PUBLISHED, options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, manage_inventory: false, prices: [{ currency_code: "inr", amount: 900 }] }], sales_channels: [{ id: channel }] }],
        },
      })
      variantId = result[0].variants[0].id
    })
    afterEach(() => {
      if (before === undefined) delete process.env.MANUAL_PAYMENTS
      else process.env.MANUAL_PAYMENTS = before
    })

    async function readyBag() {
      const { data } = await api.post("/store/carts", { region_id: regionId }, store)
      const cartId = data.cart.id as string
      await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variantId, quantity: 1 }, store)
      await api.post(`/store/carts/${cartId}`, { shipping_address: { first_name: "Asha", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, store)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cartId}`, store)
      await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: opts.shipping_options[0].id }, store)
      const { data: pc } = await api.post("/store/payment-collections", { cart_id: cartId }, store)
      return { cartId, collectionId: pc.payment_collection.id as string }
    }

    it("refuses the manual (unpaid) provider when manual payments are off", async () => {
      process.env.MANUAL_PAYMENTS = "false"
      const { collectionId } = await readyBag()
      const r = await api.post(`/store/payment-collections/${collectionId}/payment-sessions`, { provider_id: "pp_system_default" }, store).catch(fail)
      expect(r.status).toBe(400)
      expect(r.data.message).toMatch(/Please pay online/)
    })

    it("refuses to complete a bag that already has a manual session once manual payments are off", async () => {
      const { cartId, collectionId } = await readyBag()
      await api.post(`/store/payment-collections/${collectionId}/payment-sessions`, { provider_id: "pp_system_default" }, store)
      process.env.MANUAL_PAYMENTS = "false"
      const r = await api.post(`/store/carts/${cartId}/complete`, {}, store).catch(fail)
      expect(r.status).toBe(400)
      const { data } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } })
      expect(data).toHaveLength(0)
    })

    it("allows it in development and tests", async () => {
      process.env.MANUAL_PAYMENTS = "true"
      const { cartId, collectionId } = await readyBag()
      await api.post(`/store/payment-collections/${collectionId}/payment-sessions`, { provider_id: "pp_system_default" }, store)
      expect((await api.post(`/store/carts/${cartId}/complete`, {}, store)).data.type).toBe("order")
    })
  },
})
