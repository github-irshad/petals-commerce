import crypto from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { updateProductVariantsWorkflow, updatePromotionsWorkflow } from "@medusajs/medusa/core-flows"
import { finishRefund, lastRefund, pay, refundMessage, rzp, stubRazorpay } from "../helpers/razorpay-stub"
import { adminHeaders, placeOrder, setUpShop, shopper, type Who } from "../helpers/shop"
import { retryPackageRefunds } from "../../src/lib/order-care/refunds"
import { LONG_LOOKBACK_DAYS } from "../../src/lib/payment-lookback"
import { refundPaymentsWithoutOrder } from "../../src/lib/payment-orphans"
import { RAZORPAY_PROVIDER_ID } from "../../src/lib/payment-providers"
import { reconcileRazorpayCarts } from "../../src/lib/payment-reconcile"
import { razorpayPaymentSource } from "../../src/modules/payment-razorpay/orphans"

jest.setTimeout(4 * 60 * 1000)

type Row = Record<string, any>
const fail = (error: { response: { status: number; data: Row } }) => error.response

// What can go wrong between the shopper, Razorpay and us (EC-301): one order or one full refund, never both or neither.
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    let shop: Awaited<ReturnType<typeof setUpShop>>
    let admin: Who
    let asha: Who

    beforeEach(async () => {
      stubRazorpay()
      const container = getContainer()
      shop = await setUpShop(container, [["blr", "Saree", 1000], ["kochi", "Mundu", 1500]])
      const codes: string[] = []
      const notifications = container.resolve(Modules.NOTIFICATION)
      const original = notifications.createNotifications.bind(notifications)
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        if (n.template === "shopper-otp-dev") codes.push(n.data.code)
        return original(n)
      })
      admin = await adminHeaders(container)
      asha = await shopper(api, shop.store, codes)("9811111111")
    })
    afterEach(() => jest.restoreAllMocks())

    async function bag(coupons: string[] = []) {
      const { data } = await api.post("/store/carts", { region_id: shop.regionId, email: "asha@example.com" }, asha)
      const cartId = data.cart.id as string
      await api.post(`/store/carts/${cartId}/line-items`, { variant_id: shop.variants.Saree, quantity: 1 }, asha)
      if (coupons.length) await api.post(`/store/carts/${cartId}/promotions`, { promo_codes: coupons }, asha)
      await api.post(`/store/carts/${cartId}`, { shipping_address: { first_name: "Asha", last_name: "K", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, asha)
      const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cartId}`, asha)
      await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: opts.shipping_options[0].id }, asha)
      const { data: pc } = await api.post("/store/payment-collections", { cart_id: cartId }, asha)
      return { cartId, collectionId: pc.payment_collection.id as string }
    }
    const startPaying = (collectionId: string) => api.post(`/store/payment-collections/${collectionId}/payment-sessions`, { provider_id: RAZORPAY_PROVIDER_ID }, asha)
    async function checkout(coupons: string[] = []) {
      const { cartId, collectionId } = await bag(coupons)
      const { data } = await startPaying(collectionId)
      return { cartId, orderId: data.payment_collection.payment_sessions[0].data.razorpay_order_id as string }
    }
    const place = (cartId: string) => api.post(`/store/carts/${cartId}/complete`, {}, asha).catch(fail)
    const ordersFor = async (cartId: string) => (await getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } })).data
    const check = () => reconcileRazorpayCarts(getContainer(), { quietMinutes: 0 })
    const leftOver = (options = {}) => refundPaymentsWithoutOrder(getContainer(), razorpayPaymentSource()!, { quietMinutes: 0, ...options })
    const hook = (event: string, orderId: string) => {
      const body = JSON.stringify({ event, payload: { payment: { entity: { id: "pay_x", order_id: orderId } } } })
      return api.post("/hooks/payment/razorpay_razorpay", body, { headers: { "content-type": "application/json", "x-razorpay-signature": crypto.createHmac("sha256", "dummy-webhook-secret").update(body).digest("hex") } })
    }
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const paidBack = () => rzp.refunds.reduce((a, b) => a + b, 0)

    it("places a paid order on the next try when Razorpay is down while we confirm it", async () => {
      const { cartId, orderId } = await checkout()
      pay(orderId, "captured")
      rzp.broken = { status: 502, times: 1 }
      const first = await place(cartId)
      expect(first.data.type).not.toBe("order")
      expect(JSON.stringify(first.data)).not.toMatch(/Razorpay|502/)
      expect((await place(cartId)).data.type).toBe("order")
      expect(await ordersFor(cartId)).toHaveLength(1)
      expect(rzp.refunds).toEqual([])
    })

    it("says online payment isn't available when our Razorpay keys are refused, and works again once they are right", async () => {
      const { collectionId } = await bag()
      rzp.broken = { status: 401, times: 1 }
      const refused = await startPaying(collectionId).catch(fail)
      expect(refused.status).toBeGreaterThanOrEqual(400)
      expect(refused.data.message).toMatch(/Online payment isn't available right now/)
      expect(rzp.calls.filter((c) => c === "POST /orders")).toHaveLength(1)
      expect((await startPaying(collectionId)).status).toBe(200)
    })

    it("waits for a UPI payment the bank confirms late, and a late 'failed' message can't undo the order", async () => {
      const { cartId, orderId } = await checkout()
      pay(orderId, "created")
      expect((await place(cartId)).data.type).not.toBe("order")
      expect(await check()).toEqual({ placed: 0, refunded: 0 })
      expect(await leftOver()).toEqual({ refunded: 0, failed: 0, deferred: 0 })
      rzp.payments.get(orderId)![0].status = "captured"
      expect(await check()).toEqual({ placed: 1, refunded: 0 })
      await hook("payment.failed", orderId)
      await wait(1500)
      expect(await ordersFor(cartId)).toHaveLength(1)
      expect(rzp.refunds).toEqual([])
    })

    it("makes one order when the browser, Razorpay's message and the payment check all arrive together", async () => {
      const { cartId, orderId } = await checkout()
      pay(orderId, "captured")
      await Promise.all([place(cartId), hook("payment.captured", orderId), check(), place(cartId)])
      await wait(2000)
      await place(cartId)
      expect(await ordersFor(cartId)).toHaveLength(1)
      expect(await leftOver()).toMatchObject({ refunded: 0, failed: 0 })
      expect(rzp.refunds).toEqual([])
    })

    it("refunds a second payment for the same bag once, and keeps the order", async () => {
      const { cartId, orderId } = await checkout()
      pay(orderId, "captured")
      pay(orderId, "captured")
      expect((await place(cartId)).data.type).toBe("order")
      expect(await leftOver()).toMatchObject({ refunded: 1 })
      expect(await leftOver()).toMatchObject({ refunded: 0 })
      expect(rzp.refunds).toEqual([rzp.orders.get(orderId)!.amount])
      expect(await ordersFor(cartId)).toHaveLength(1)
    })

    async function soldOut() {
      const { cartId, orderId } = await checkout()
      pay(orderId, "captured")
      await getContainer().resolve(Modules.INVENTORY).updateInventoryLevels([{ inventory_item_id: shop.inventory.Saree, location_id: shop.locationId, stocked_quantity: 0 }])
      return { cartId, amount: rzp.orders.get(orderId)!.amount }
    }

    it("still pays the money back when the item sold out and the first refund doesn't go through", async () => {
      const { cartId, amount } = await soldOut()
      rzp.failRefunds = 1
      expect(await check()).toEqual({ placed: 0, refunded: 0 })
      expect(rzp.refunds).toEqual([])
      for (let i = 0; i < 2; i++) {
        await check()
        await leftOver()
      }
      expect(rzp.refunds).toEqual([amount])
      expect(await ordersFor(cartId)).toHaveLength(0)
    })

    it("pays the money back again when the item sold out and Razorpay fails the refund days later", async () => {
      const { cartId, amount } = await soldOut()
      rzp.refundStatus = "pending"
      expect(await check()).toEqual({ placed: 0, refunded: 1 })
      expect(rzp.refunds).toEqual([amount])
      rzp.refundStatus = "processed"
      finishRefund(lastRefund().id, "failed")
      const { body, headers } = refundMessage(lastRefund().id, "failed")
      await api.post("/hooks/payment/razorpay_razorpay", body, { headers })
      await wait(1500)
      const days = { now: new Date(Date.now() + 5 * 86_400_000), lookbackDays: LONG_LOOKBACK_DAYS }
      await leftOver(days)
      await leftOver(days)
      expect(rzp.refunds).toEqual([amount, amount])
      expect([...rzp.payments.values()].flat().map((p) => p.amount_refunded)).toEqual([amount])
      expect(await ordersFor(cartId)).toHaveLength(0)
    })

    // The refund goes through but its answer is lost. `down`: Razorpay can't be asked straight after either.
    it.each([0, 1])("never places an order on a payment that was already refunded, and the shopper can pay again (down: %i)", async (down) => {
      const { cartId, amount } = await soldOut()
      rzp.timeoutAfterRefund = 1
      rzp.downAfterTimeout = down
      expect(await check()).toEqual({ placed: 0, refunded: down ? 0 : 1 })
      expect(rzp.refunds).toEqual([amount])
      await getContainer().resolve(Modules.INVENTORY).updateInventoryLevels([{ inventory_item_id: shop.inventory.Saree, location_id: shop.locationId, stocked_quantity: 5 }])
      expect((await place(cartId)).data.type).not.toBe("order")
      await check()
      await leftOver()
      expect(await ordersFor(cartId)).toHaveLength(0)
      expect(rzp.refunds).toEqual([amount])

      const { data: cart } = await api.get(`/store/carts/${cartId}?fields=payment_collection.id`, asha)
      const again = await startPaying(cart.cart.payment_collection.id).catch(fail)
      expect(again.status).toBe(200)
      const session = (again.data as Row).payment_collection.payment_sessions.find((s: Row) => s.status === "pending")
      pay(session.data.razorpay_order_id, "captured")
      expect((await place(cartId)).data.type).toBe("order")
      expect(await leftOver()).toMatchObject({ refunded: 0, failed: 0 })
      expect(rzp.refunds).toEqual([amount])
    })

    it("takes a new payment on the same bag after a refund, without the shopper starting over", async () => {
      const { cartId, amount } = await soldOut()
      expect(await check()).toEqual({ placed: 0, refunded: 1 })
      await getContainer().resolve(Modules.INVENTORY).updateInventoryLevels([{ inventory_item_id: shop.inventory.Saree, location_id: shop.locationId, stocked_quantity: 5 }])
      expect((await place(cartId)).data.type).not.toBe("order")
      const { data } = await api.get(`/store/carts/${cartId}?fields=payment_collection.payment_sessions.*`, asha)
      const sessions = data.cart.payment_collection.payment_sessions as Row[]
      pay(sessions.find((s) => s.status === "pending")!.data.razorpay_order_id, "captured")
      expect((await place(cartId)).data.type).toBe("order")
      expect(await leftOver()).toMatchObject({ refunded: 0, failed: 0 })
      expect(rzp.refunds).toEqual([amount])
    })

    it("refunds two packages cancelled at the same moment, each its own share, once", async () => {
      const { orderId, group } = await placeOrder(api, getContainer(), shop, ["Saree", "Mundu"], asha)
      const all = await Promise.all(group.allocations.map((a) => api.post(`/store/v1/orders/${orderId}/packages/${a.order_id}/cancel`, { reason: "changed_mind" }, asha).catch(fail)))
      expect(all.map((r) => r.status)).toEqual([200, 200])
      await retryPackageRefunds(getContainer())
      await retryPackageRefunds(getContainer())
      const shares = group.allocations.map((a) => Math.round(Number(a.amount) * 100))
      expect([...rzp.refunds].sort()).toEqual([...shares].sort())
      const { data } = await api.get("/admin/v1/package-refunds", admin)
      expect(data.refunds.map((r: Row) => r.status)).toEqual(["refunded", "refunded"])
    })

    it("keeps the paid price when the seller changes it before the order is placed", async () => {
      const { cartId, orderId } = await checkout()
      const paid = rzp.orders.get(orderId)!.amount
      pay(orderId, "captured")
      await updateProductVariantsWorkflow(getContainer()).run({ input: { selector: { id: shop.variants.Saree }, update: { prices: [{ currency_code: "inr", amount: 1300 }] } } })
      const placed = await place(cartId)
      expect(placed.data.type).toBe("order")
      expect(Math.round(Number(placed.data.order.total) * 100)).toBe(paid)
      expect(await leftOver()).toEqual({ refunded: 0, failed: 0, deferred: 0 })
    })

    it("gives one order at the paid total, or a full refund, when a coupon ends after the shopper paid", async () => {
      const { data: made } = await api.post("/admin/promotions", { code: "WELCOME10", type: "standard", status: "active", application_method: { type: "percentage", target_type: "items", allocation: "across", value: 10, currency_code: "inr" } }, admin)
      const { cartId, orderId } = await checkout(["WELCOME10"])
      const paid = rzp.orders.get(orderId)!.amount
      pay(orderId, "captured")
      await updatePromotionsWorkflow(getContainer()).run({ input: { promotionsData: [{ id: made.promotion.id, status: "inactive" }] } })
      await place(cartId)
      await check()
      await leftOver()
      const orders = await ordersFor(cartId)
      expect([orders.length, paidBack()]).toEqual(orders.length ? [1, 0] : [0, paid])
    })
  },
})
