import type { PaymentWithoutOrderSource } from "../../lib/payment-orphans"
import { deploymentTag, RazorpayClient, type RazorpayPayment } from "./client"
import { razorpayRefundSource, toProviderRefund } from "./refunds"

const PAGE = 100 // Razorpay's largest page
const MAX_PAGES = 30

/** Razorpay's payments created in [from, to], newest first. `complete` is false when there were more than one run reads. */
async function recent(client: RazorpayClient, from: Date, to: Date) {
  const payments: RazorpayPayment[] = []
  const range = { from: Math.floor(from.getTime() / 1000), to: Math.floor(to.getTime() / 1000) }
  for (let page = 0; page < MAX_PAGES; page++) {
    const { items } = await client.listPayments({ ...range, count: PAGE, skip: page * PAGE })
    payments.push(...items)
    if (items.length < PAGE) return { payments, complete: true }
  }
  return { payments, complete: false }
}

/**
 * Razorpay's side of the "paid but no order" check (#208): its captured
 * payments, which of our payment sessions each was made for (the session id
 * we put in the Razorpay order's notes), and refunds. Null without keys.
 */
export function razorpayPaymentSource(env: NodeJS.ProcessEnv = process.env): PaymentWithoutOrderSource | null {
  const keyId = env.RAZORPAY_KEY_ID?.trim()
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim()
  if (!keyId || !keySecret) return null
  const client = new RazorpayClient(keyId, keySecret)
  const shop = deploymentTag(env)
  return {
    provider: "razorpay",
    providerId: "pp_razorpay_razorpay",
    async listCaptured(from, to) {
      const { payments, complete } = await recent(client, from, to)
      const captured = payments.filter((p) => p.status === "captured" && p.order_id)
      return { payments: captured.map((p) => ({ id: p.id, orderId: p.order_id!, amount: p.amount, refunded: p.amount_refunded ?? 0, currency: p.currency })), complete }
    },
    async listPaidOrders(from, to) {
      const { payments, complete } = await recent(client, from, to)
      const paid = payments.filter((p) => (p.status === "captured" || p.status === "authorized") && p.order_id)
      return { orderIds: new Set(paid.map((p) => p.order_id!)), complete }
    },
    async isHeld(paymentId) {
      const p = await client.getPayment(paymentId)
      return (p.status === "captured" || p.status === "authorized") && !p.amount_refunded
    },
    async sessionOf(orderId) {
      const order = await client.getOrder(orderId)
      const notes = !Array.isArray(order.notes) ? order.notes : undefined
      // Ours only when this deployment made it (another one may share the Razorpay account).
      if (!notes || notes.shop !== shop) return null
      const id = notes.session_id
      return typeof id === "string" && id.startsWith("payses_") ? id : null
    },
    paymentIdOf: (data) => (typeof data?.razorpay_payment_id === "string" ? data.razorpay_payment_id : undefined),
    orderIdOf: (data) => (typeof data?.razorpay_order_id === "string" ? data.razorpay_order_id : undefined),
    findRefund: (paymentId, receipt) => razorpayRefundSource(env)!.find(paymentId, receipt),
    async refund(paymentId, amount, notes, receipt) {
      const refund = await client.refundPayment(paymentId, amount, notes, receipt)
      return toProviderRefund(refund)
    },
  }
}
