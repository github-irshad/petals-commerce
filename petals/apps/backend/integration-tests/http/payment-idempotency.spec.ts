import crypto from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createInventoryLevelsWorkflow, createProductsWorkflow } from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import regionIndiaRazorpay from "../../src/migration-scripts/region-india-razorpay"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import sbmDeliveryOption from "../../src/migration-scripts/sbm-delivery-option"
import { ensureDemoSeller } from "../../src/lib/demo-seller"
import { RAZORPAY_PROVIDER_ID } from "../../src/lib/payment-providers"
import { pay, rzp, stubRazorpay } from "../helpers/razorpay-stub"
import { reconcileRazorpayCarts } from "../../src/lib/payment-reconcile"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

// One order per payment, whatever the browser or Razorpay repeats (board #42, CLAUDE.md "idempotency keys on order placement").
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let regionId: string
    let variantId: string
    let level: { inventory_item_id: string; location_id: string }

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
          products: [{ title: "Last saree", status: ProductStatus.PUBLISHED, options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, weight: 600, manage_inventory: true, prices: [{ currency_code: "inr", amount: 2400 }] }], sales_channels: [{ id: channel }] }],
        },
      })
      variantId = result[0].variants[0].id
      const { data: loc } = await query.graph({ entity: "stock_location", fields: ["id"], filters: { name: "Selected by Mike – India" } })
      const { data: inv } = await query.graph({ entity: "product_variant", fields: ["inventory_items.inventory_item_id"], filters: { id: variantId } })
      level = { inventory_item_id: inv[0].inventory_items![0]!.inventory_item_id, location_id: loc[0].id }
      await createInventoryLevelsWorkflow(container).run({ input: { inventory_levels: [{ ...level, stocked_quantity: 1 }] } })
    })
    afterEach(() => jest.restoreAllMocks())

    async function checkout() {
      const { data } = await api.post("/store/carts", { region_id: regionId, email: "asha@example.com" }, store)
      const cartId = data.cart.id as string
      await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variantId, quantity: 1 }, store)
      await api.post(`/store/carts/${cartId}`, { shipping_address: { first_name: "Asha", last_name: "K", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, store)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cartId}`, store)
      await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: opts.shipping_options[0].id }, store)
      const { data: pc } = await api.post("/store/payment-collections", { cart_id: cartId }, store)
      const { data: withSession } = await api.post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: RAZORPAY_PROVIDER_ID }, store)
      const session = withSession.payment_collection.payment_sessions[0]
      return { cartId, session, orderId: session.data.razorpay_order_id as string }
    }
    const ordersFor = async (cartId: string) =>
      (await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } })).data

    it("places one order when Place order is pressed several times at once", async () => {
      const { cartId, orderId } = await checkout()
      pay(orderId, "captured")
      const results = await Promise.all([1, 2, 3].map(() => api.post(`/store/carts/${cartId}/complete`, {}, store).catch(fail)))
      const placed = results.filter((r) => r.data?.type === "order").map((r) => r.data.order.id)
      expect(placed.length).toBeGreaterThan(0)
      expect(new Set(placed).size).toBe(1)
      expect(await ordersFor(cartId)).toHaveLength(1)
      // Pressing it again later returns the same order.
      const again = await api.post(`/store/carts/${cartId}/complete`, {}, store).catch(fail)
      expect(again.data.type === "order" ? again.data.order.id : placed[0]).toBe(placed[0])
      expect(await ordersFor(cartId)).toHaveLength(1)
      // One payment, one stock unit reserved.
      const reservations = await getContainer().resolve(Modules.INVENTORY).listReservationItems({})
      expect(reservations).toHaveLength(1)
    })

    it("refunds in full when the payment went through but the item sold out before the order was placed", async () => {
      const { cartId, orderId } = await checkout()
      pay(orderId, "captured")
      // Someone else bought the last one meanwhile.
      await getContainer().resolve(Modules.INVENTORY).updateInventoryLevels([{ ...level, stocked_quantity: 0 }])
      const res = await api.post(`/store/carts/${cartId}/complete`, {}, store).catch(fail)
      expect(res.data.type ?? "error").not.toBe("order")
      expect(await ordersFor(cartId)).toHaveLength(0)
      // Not refunded straight away: the shopper's retries and the webhook get their chance first.
      expect(rzp.refunds).toEqual([])
      // The payment check (every 5 minutes, for bags quiet 15 minutes) gives it back in full.
      expect(await reconcileRazorpayCarts(getContainer(), { quietMinutes: 0 })).toEqual({ placed: 0, refunded: 1 })
      expect(rzp.refunds).toEqual([rzp.orders.get(orderId)!.amount])
      expect(await ordersFor(cartId)).toHaveLength(0)
      // Running it again changes nothing.
      expect(await reconcileRazorpayCarts(getContainer(), { quietMinutes: 0 })).toEqual({ placed: 0, refunded: 0 })
      expect(rzp.refunds).toHaveLength(1)
    })

    it("places the order when the shopper paid but neither the browser nor the webhook came back", async () => {
      const { cartId, orderId } = await checkout()
      pay(orderId, "captured")
      // Still within the quiet period: left alone.
      expect(await reconcileRazorpayCarts(getContainer())).toEqual({ placed: 0, refunded: 0 })
      expect(await reconcileRazorpayCarts(getContainer(), { quietMinutes: 0 })).toEqual({ placed: 1, refunded: 0 })
      expect(await ordersFor(cartId)).toHaveLength(1)
      expect(rzp.refunds).toEqual([])
    })

    it("places no order on a failed payment, and the shopper can pay again", async () => {
      const { cartId, orderId } = await checkout()
      pay(orderId, "failed")
      const body = JSON.stringify({ event: "payment.failed", payload: { payment: { entity: { id: "pay_f", order_id: orderId, status: "failed" } } } })
      const signature = crypto.createHmac("sha256", "dummy-webhook-secret").update(body).digest("hex")
      await api.post("/hooks/payment/razorpay_razorpay", body, { headers: { "content-type": "application/json", "x-razorpay-signature": signature } })
      await new Promise((r) => setTimeout(r, 1500))
      expect(await ordersFor(cartId)).toHaveLength(0)
      expect((await api.post(`/store/carts/${cartId}/complete`, {}, store).catch(fail)).data.type ?? "error").not.toBe("order")

      // Second try on the same Razorpay order succeeds.
      pay(orderId, "captured")
      expect((await api.post(`/store/carts/${cartId}/complete`, {}, store)).data.type).toBe("order")
      expect(await ordersFor(cartId)).toHaveLength(1)
      // An abandoned or failed checkout never held stock: only the placed order reserved it.
      expect(await getContainer().resolve(Modules.INVENTORY).listReservationItems({})).toHaveLength(1)
    })

    it("gets through when Razorpay says we ask too often (EC-298)", async () => {
      rzp.tooMany = 2
      const { cartId, orderId } = await checkout()
      expect(rzp.calls).toEqual(["POST /orders", "POST /orders", "POST /orders"])
      pay(orderId, "captured")
      rzp.tooMany = 1
      expect((await api.post(`/store/carts/${cartId}/complete`, {}, store)).data.type).toBe("order")
      const [payment] = await getContainer().resolve(Modules.PAYMENT).listPayments({})
      rzp.tooMany = 1
      await getContainer().resolve(Modules.PAYMENT).refundPayment({ payment_id: payment.id, amount: 100, idempotency_key: "prfd_test" })
      expect(rzp.refunds).toEqual([10000])
    })

    it("finds the one paid bag behind hundreds of unpaid ones with a handful of requests, and none for the unpaid (EC-298)", async () => {
      const { cartId, session, orderId } = await checkout()
      // 600 older sessions nobody paid, more than one page.
      const db = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await db.raw(
        `insert into payment_collection (id, currency_code, amount, raw_amount, status) select 'pay_col_old' || n, currency_code, amount, raw_amount, status from payment_collection, generate_series(1, 600) n where id = ?`,
        [session.payment_collection_id]
      )
      await db.raw(
        `insert into payment_session (id, currency_code, amount, raw_amount, provider_id, data, context, status, payment_collection_id, created_at, updated_at)
         select 'payses_old' || n, currency_code, amount, raw_amount, provider_id, jsonb_build_object('razorpay_order_id', 'order_old' || n), context, status, 'pay_col_old' || n, now() - interval '2 hours', now() - interval '2 hours'
         from payment_session, generate_series(1, 600) n where id = ?`,
        [session.id]
      )
      rzp.calls = []
      // Nothing paid: one request, whatever the number of bags.
      expect(await reconcileRazorpayCarts(getContainer(), { quietMinutes: 0 })).toEqual({ placed: 0, refunded: 0 })
      expect(rzp.calls).toHaveLength(1)
      pay(orderId, "captured")
      expect(await reconcileRazorpayCarts(getContainer(), { quietMinutes: 0, paymentHours: 2 })).toEqual({ placed: 1, refunded: 0 })
      expect(await ordersFor(cartId)).toHaveLength(1)
      expect(rzp.calls.length).toBeLessThan(8)
    })
  },
})
