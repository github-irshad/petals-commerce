import type { ProviderRefund, RefundStatusSource } from "../../lib/refund-status"
import { RazorpayClient, validWebhookSignature, type RazorpayRefund } from "./client"

/** Anything Razorpay doesn't call processed or failed is still on its way. */
export const toProviderRefund = (r: RazorpayRefund): ProviderRefund => ({
  id: r.id,
  payment_id: r.payment_id,
  receipt: r.receipt ?? null,
  status: r.status === "processed" || r.status === "failed" ? r.status : "pending",
})

/** Razorpay's side of refund statuses (EC-297). Null without keys. */
export function razorpayRefundSource(env: NodeJS.ProcessEnv = process.env): RefundStatusSource | null {
  const keyId = env.RAZORPAY_KEY_ID?.trim()
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim()
  if (!keyId || !keySecret) return null
  const client = new RazorpayClient(keyId, keySecret)
  return {
    provider: "razorpay",
    providerId: "pp_razorpay_razorpay",
    paymentIdOf: (data) => (typeof data?.razorpay_payment_id === "string" ? data.razorpay_payment_id : undefined),
    async get(refundId) {
      return toProviderRefund(await client.getRefund(refundId))
    },
    async find(paymentId, receipt) {
      const { items } = await client.listRefunds(paymentId)
      const made = (items ?? []).filter((r) => r.receipt === receipt)
      const r = made.find((x) => x.status !== "failed") ?? made[0]
      return r ? toProviderRefund(r) : null
    },
    fromWebhook({ rawData, headers }) {
      const signature = headers["x-razorpay-signature"] ?? headers["X-Razorpay-Signature"]
      if (!validWebhookSignature(rawData, typeof signature === "string" ? signature : undefined, env.RAZORPAY_WEBHOOK_SECRET ?? "")) return null
      // Read from the signed bytes, never from the parsed copy beside them.
      let body: { event?: string; payload?: { refund?: { entity?: RazorpayRefund } } }
      try {
        body = JSON.parse(rawData.toString())
      } catch {
        return null
      }
      const refund = body.payload?.refund?.entity
      if ((body.event !== "refund.processed" && body.event !== "refund.failed") || typeof refund?.id !== "string") return null
      return toProviderRefund(refund)
    },
  }
}
