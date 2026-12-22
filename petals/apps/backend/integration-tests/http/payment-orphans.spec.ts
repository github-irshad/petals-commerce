import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, generateJwtToken, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createInventoryLevelsWorkflow, createProductsWorkflow } from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import regionIndiaRazorpay from "../../src/migration-scripts/region-india-razorpay"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import sbmDeliveryOption from "../../src/migration-scripts/sbm-delivery-option"
import { ensureDemoSeller } from "../../src/lib/demo-seller"
import { RAZORPAY_PROVIDER_ID } from "../../src/lib/payment-providers"
import { refundPaymentsWithoutOrder } from "../../src/lib/payment-orphans"
import { reconcileRazorpayCarts } from "../../src/lib/payment-reconcile"
import { razorpayPaymentSource } from "../../src/modules/payment-razorpay/orphans"
import { pay, rzp, stubRazorpay } from "../helpers/razorpay-stub"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

// Paid, but the payment has no order (board #208): refunded in full, once.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let admin: { headers: Record<string, string> }
    let regionId: string
    let variantId: string

    beforeEach(async () => {
      stubRazorpay()
      const container = getContainer()
      await regionIndiaGst({ container })
      await regionIndiaRazorpay({ container } as never)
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
          products: [{ title: "Silk stole", status: ProductStatus.PUBLISHED, options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, weight: 300, manage_inventory: true, prices: [{ currency_code: "inr", amount: 1200 }] }], sales_channels: [{ id: channel }] }],
        },
      })
      variantId = result[0].variants[0].id
      const { data: loc } = await query.graph({ entity: "stock_location", fields: ["id"], filters: { name: "Selected by Mike – India" } })
      const { data: inv } = await query.graph({ entity: "product_variant", fields: ["inventory_items.inventory_item_id"], filters: { id: variantId } })
      await createInventoryLevelsWorkflow(container).run({ input: { inventory_levels: [{ inventory_item_id: inv[0].inventory_items![0]!.inventory_item_id, location_id: loc[0].id, stocked_quantity: 10 }] } })

      const user = await container.resolve(Modules.USER).createUsers({ email: "mike@test.local" })
      const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: "mike@test.local" }] })
      const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
      admin = { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret, expiresIn: "1h" })}` } }
    })
    afterEach(() => jest.restoreAllMocks())

    async function startCheckout() {
      const { data } = await api.post("/store/carts", { region_id: regionId, email: "asha@example.com" }, store)
      const cartId = data.cart.id as string
      await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variantId, quantity: 1 }, store)
      await api.post(`/store/carts/${cartId}`, { shipping_address: { first_name: "Asha", last_name: "K", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, store)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cartId}`, store)
      await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: opts.shipping_options[0].id }, store)
      return cartId
    }
    async function paymentSession(cartId: string) {
      const { data: c } = await api.get(`/store/carts/${cartId}?fields=payment_collection.id`, store)
      const pcId = c.cart.payment_collection?.id ?? (await api.post("/store/payment-collections", { cart_id: cartId }, store)).data.payment_collection.id
      const { data } = await api.post(`/store/payment-collections/${pcId}/payment-sessions`, { provider_id: RAZORPAY_PROVIDER_ID }, store)
      return data.payment_collection.payment_sessions.find((s: { provider_id: string }) => s.provider_id === RAZORPAY_PROVIDER_ID).data.razorpay_order_id as string
    }
    const run = () => refundPaymentsWithoutOrder(getContainer(), razorpayPaymentSource()!, { quietMinutes: 0 })

    it("refunds a payment left behind when the bag changed after paying, exactly once, and lists it in admin", async () => {
      const cartId = await startCheckout()
      const firstOrder = await paymentSession(cartId)
      pay(firstOrder, "captured")
      const paid = rzp.orders.get(firstOrder)!.amount
      // A second tab adds another stole before the order is placed: checkout starts a new payment.
      await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variantId, quantity: 1 }, store)
      const secondOrder = await paymentSession(cartId)
      expect(secondOrder).not.toBe(firstOrder)

      expect(await run()).toEqual({ refunded: 1, failed: 0, deferred: 0 })
      expect(rzp.refunds).toEqual([paid])
      // Running again, or two runs, never refunds twice.
      expect(await run()).toEqual({ refunded: 0, failed: 0, deferred: 0 })
      expect(rzp.refunds).toHaveLength(1)

      // The shopper pays the new total and the order is placed: that payment is never refunded.
      pay(secondOrder, "captured")
      expect((await api.post(`/store/carts/${cartId}/complete`, {}, store)).data.type).toBe("order")
      expect(await run()).toEqual({ refunded: 0, failed: 0, deferred: 0 })
      expect(rzp.refunds).toHaveLength(1)

      const list = (await api.get("/admin/v1/payment-checks/refunds", admin)).data
      expect(list.count).toBe(1)
      expect(list.refunds[0]).toMatchObject({ provider: "razorpay", provider_order_id: firstOrder, amount: paid, status: "refunded", attempts: 1 })
      expect(list.refunds[0].provider_refund_id).toMatch(/^rfnd_/)
      expect(list.refunds[0].reason).toMatch(/bag/)
      // Admin only, and the query is checked.
      expect((await api.get("/admin/v1/payment-checks/refunds", store).catch(fail)).status).toBe(401)
      expect((await api.get("/admin/v1/payment-checks/refunds?limit=500", admin).catch(fail)).status).toBe(400)
    })

    it("leaves the open bag's own payment to the payment check, and never touches a recent payment", async () => {
      const cartId = await startCheckout()
      const orderId = await paymentSession(cartId)
      pay(orderId, "captured")
      // Still inside the quiet window.
      expect(await refundPaymentsWithoutOrder(getContainer(), razorpayPaymentSource()!)).toEqual({ refunded: 0, failed: 0, deferred: 0 })
      // The bag's current payment: the 5-minute check places the order instead.
      expect(await run()).toEqual({ refunded: 0, failed: 0, deferred: 1 })
      expect(await reconcileRazorpayCarts(getContainer(), { quietMinutes: 0 })).toEqual({ placed: 1, refunded: 0 })
      expect(await run()).toEqual({ refunded: 0, failed: 0, deferred: 0 })
      expect(rzp.refunds).toEqual([])
    })

    it("ignores payments our checkout didn't make", async () => {
      // E.g. a payment link made in Razorpay's dashboard.
      rzp.orders.set("order_link", { id: "order_link", amount: 50000, currency: "INR", notes: {}, receipt: "link" })
      pay("order_link", "captured")
      // Or a checkout on another deployment sharing the Razorpay account (e.g. staging and a laptop on test keys).
      rzp.orders.set("order_staging", { id: "order_staging", amount: 50000, currency: "INR", notes: { session_id: "payses_01OTHERDEPLOYMENT", shop: "someone-else" }, receipt: "x" })
      pay("order_staging", "captured")
      expect(await run()).toEqual({ refunded: 0, failed: 0, deferred: 0 })
      expect(rzp.refunds).toEqual([])
    })

    it("tries a failed refund again on the next run", async () => {
      const cartId = await startCheckout()
      const firstOrder = await paymentSession(cartId)
      pay(firstOrder, "captured")
      await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variantId, quantity: 1 }, store)
      await paymentSession(cartId)

      rzp.failRefunds = 1
      expect(await run()).toEqual({ refunded: 0, failed: 1, deferred: 0 })
      let list = (await api.get("/admin/v1/payment-checks/refunds?status=failed", admin)).data
      expect(list.refunds[0]).toMatchObject({ status: "failed", attempts: 1 })
      expect(list.refunds[0].error).toMatch(/trouble/)

      expect(await run()).toEqual({ refunded: 1, failed: 0, deferred: 0 })
      expect(rzp.refunds).toEqual([rzp.orders.get(firstOrder)!.amount])
      list = (await api.get("/admin/v1/payment-checks/refunds", admin)).data
      expect(list.refunds[0]).toMatchObject({ status: "refunded", attempts: 2, error: null })
    })
  },
})
