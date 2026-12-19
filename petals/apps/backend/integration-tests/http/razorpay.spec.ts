import crypto from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow } from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import regionIndiaRazorpay from "../../src/migration-scripts/region-india-razorpay"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import sbmDeliveryOption from "../../src/migration-scripts/sbm-delivery-option"
import { ensureDemoSeller } from "../../src/lib/demo-seller"
import { RAZORPAY_PROVIDER_ID } from "../../src/lib/payment-providers"

jest.setTimeout(3 * 60 * 1000)

type Res = { status: number; data: Record<string, any> }
const fail = (error: { response: Res }) => error.response

/**
 * A stand-in for Razorpay's REST API (api.razorpay.com), in this process.
 * Orders and their payments live in `rzp`; the test decides what was paid.
 */
type RzpPayment = { id: string; amount: number; currency: string; status: string; order_id: string }
const rzp = { orders: new Map<string, { id: string; amount: number; currency: string; notes: Record<string, string>; receipt: string }>(), payments: new Map<string, RzpPayment[]>(), calls: [] as string[], refunds: [] as number[] }
let seq = 0
const realFetch = global.fetch
function stubRazorpay() {
  jest.spyOn(global, "fetch").mockImplementation(async (input: any, init?: any) => {
    const url = String(input?.url ?? input)
    if (!url.startsWith("https://api.razorpay.com/v1")) return realFetch(input, init)
    const path = url.slice("https://api.razorpay.com/v1".length)
    const method = init?.method ?? "GET"
    rzp.calls.push(`${method} ${path}`)
    expect(init?.headers?.authorization).toBe(`Basic ${Buffer.from("rzp_test_dummy:dummy-secret").toString("base64")}`)
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
    if (method === "POST" && path === "/orders") {
      const body = JSON.parse(init.body)
      expect(body.payment_capture).toBe(1)
      const order = { id: `order_T${++seq}`, entity: "order", amount: body.amount, amount_paid: 0, currency: body.currency, notes: body.notes, receipt: body.receipt, status: "created" }
      rzp.orders.set(order.id, order)
      return json(200, order)
    }
    let m = path.match(/^\/orders\/([^/]+)\/payments$/)
    if (m) return json(200, { entity: "collection", items: rzp.payments.get(m[1]) ?? [] })
    m = path.match(/^\/orders\/([^/]+)$/)
    if (m) return rzp.orders.has(m[1]) ? json(200, rzp.orders.get(m[1])) : json(400, { error: { description: "not found" } })
    m = path.match(/^\/payments\/([^/]+)$/)
    if (m) {
      const p = [...rzp.payments.values()].flat().find((x) => x.id === m![1])
      return p ? json(200, p) : json(400, { error: { description: "not found" } })
    }
    m = path.match(/^\/payments\/([^/]+)\/refund$/)
    if (m && method === "POST") {
      rzp.refunds.push(JSON.parse(init.body).amount)
      return json(200, { id: `rfnd_T${++seq}`, entity: "refund", amount: JSON.parse(init.body).amount, payment_id: m[1], status: "processed" })
    }
    return json(400, { error: { description: `unexpected ${method} ${path}` } })
  })
}
const pay = (orderId: string, status: string, amount?: number) => {
  const order = rzp.orders.get(orderId)!
  const list = rzp.payments.get(orderId) ?? []
  list.push({ id: `pay_T${++seq}`, amount: amount ?? order.amount, currency: "INR", status, order_id: orderId })
  rzp.payments.set(orderId, list)
}

// Razorpay as a payment provider (board #41).
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let store: { headers: Record<string, string> }
    let regionId: string
    let variantId: string

    beforeEach(async () => {
      rzp.orders.clear()
      rzp.payments.clear()
      rzp.calls = []
      rzp.refunds = []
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
          products: [{ title: "Kurta", status: ProductStatus.PUBLISHED, options: [{ title: "Size", values: ["M"] }], variants: [{ title: "M", options: { Size: "M" }, weight: 400, manage_inventory: false, prices: [{ currency_code: "inr", amount: 1499.5 }] }], sales_channels: [{ id: channel }] }],
        },
      })
      variantId = result[0].variants[0].id
    })
    afterEach(() => jest.restoreAllMocks())

    /** A bag with one kurta, a Bengaluru address, delivery and a Razorpay session. */
    async function checkout() {
      const { data } = await api.post("/store/carts", { region_id: regionId, email: "asha@example.com" }, store)
      const cartId = data.cart.id as string
      await api.post(`/store/carts/${cartId}/line-items`, { variant_id: variantId, quantity: 1 }, store)
      await api.post(`/store/carts/${cartId}`, { shipping_address: { first_name: "Asha", last_name: "K", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, store)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cartId}`, store)
      await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: opts.shipping_options[0].id }, store)
      const { data: pc } = await api.post("/store/payment-collections", { cart_id: cartId }, store)
      // Whatever the browser sends with the session is ignored.
      const { data: withSession } = await api.post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: RAZORPAY_PROVIDER_ID, data: { razorpay_order_id: "order_evil", amount: 100 } }, store)
      const session = withSession.payment_collection.payment_sessions[0]
      return { cartId, session, total: Number(withSession.payment_collection.amount) }
    }

    it("is offered in India and creates a Razorpay order for the bag's total", async () => {
      const { data } = await api.get(`/store/payment-providers?region_id=${regionId}`, store)
      expect(data.payment_providers.map((p: { id: string }) => p.id)).toContain(RAZORPAY_PROVIDER_ID)

      const { session, total } = await checkout()
      // ₹1,499.50 kurta + ₹70 delivery (Kochi → Bengaluru, national, 400 g) = ₹1,569.50 → 156950 paise.
      expect(total).toBe(1569.5)
      const order = rzp.orders.get(session.data.razorpay_order_id)!
      expect(order).toMatchObject({ amount: 156950, currency: "INR", notes: { session_id: session.id } })
      expect(session.data).toEqual({ razorpay_order_id: order.id, key_id: "rzp_test_dummy", amount: 156950, currency: "INR", session_id: session.id })
    })

    it("places the order only once Razorpay says the full amount was paid", async () => {
      const { cartId, session } = await checkout()
      const orderId = session.data.razorpay_order_id as string

      // Not paid yet: no order.
      const early = await api.post(`/store/carts/${cartId}/complete`, {}, store).catch(fail)
      expect(early.data.type ?? "error").not.toBe("order")

      // A failed attempt and an underpayment don't count.
      pay(orderId, "failed")
      pay(orderId, "captured", 100)
      const under = await api.post(`/store/carts/${cartId}/complete`, {}, store).catch(fail)
      expect(under.data.type ?? "error").not.toBe("order")

      // The real payment.
      pay(orderId, "captured")
      const done = await api.post(`/store/carts/${cartId}/complete`, {}, store)
      expect(done.data.type).toBe("order")
      const { data: payments } = await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "payment", fields: ["provider_id", "amount", "captured_at", "data"], filters: { payment_session_id: session.id } })
      expect(payments[0]).toMatchObject({ provider_id: RAZORPAY_PROVIDER_ID })
      expect(Number(payments[0].amount)).toBe(1569.5)
      expect((payments[0].data as { razorpay_payment_id?: string }).razorpay_payment_id).toMatch(/^pay_T/)
    })

    it("refunds through Razorpay in paise", async () => {
      const { cartId, session } = await checkout()
      pay(session.data.razorpay_order_id, "captured")
      await api.post(`/store/carts/${cartId}/complete`, {}, store)
      const paymentModule = getContainer().resolve(Modules.PAYMENT)
      const [payment] = await paymentModule.listPayments({ payment_session_id: session.id })
      if (!payment.captured_at) await paymentModule.capturePayment({ payment_id: payment.id })
      await paymentModule.refundPayment({ payment_id: payment.id, amount: 500.25 })
      expect(rzp.refunds).toEqual([50025])
    })

    it("accepts only signed webhooks and places the order from one even if the shopper never came back", async () => {
      const { cartId, session } = await checkout()
      const orderId = session.data.razorpay_order_id as string
      pay(orderId, "captured")
      const body = JSON.stringify({ event: "order.paid", payload: { order: { entity: { id: orderId } }, payment: { entity: { id: "pay_x", order_id: orderId } } } })
      const sign = (secret: string) => crypto.createHmac("sha256", secret).update(body).digest("hex")
      const hook = (signature: string) => api.post("/hooks/payment/razorpay_razorpay", body, { headers: { "content-type": "application/json", "x-razorpay-signature": signature } })

      // Forged: nothing happens.
      await hook(sign("wrong-secret"))
      await new Promise((r) => setTimeout(r, 1500))
      const query = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const orderOf = async () => (await query.graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } })).data[0]?.order_id
      expect(await orderOf()).toBeUndefined()

      // Signed, and sent twice: one order.
      await hook(sign("dummy-webhook-secret"))
      await hook(sign("dummy-webhook-secret"))
      let placed: string | undefined
      for (let i = 0; i < 20 && !placed; i++) {
        await new Promise((r) => setTimeout(r, 500))
        placed = await orderOf()
      }
      expect(placed).toBeTruthy()
      await new Promise((r) => setTimeout(r, 1500))
      const { data: links } = await query.graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } })
      expect(links).toHaveLength(1)
    })
  },
})
