/*
 * What a payment provider says about a refund (EC-297, lifecycles §7). A
 * provider can accept a refund and pay it days later, or fail it after
 * accepting it, so "accepted" is never shown as refunded: a refund is done
 * only once the provider says it is processed. The provider's signed message
 * tells us, and a slow check asks about the ones whose message was lost.
 */

export type ProviderRefund = {
  id: string
  /** The provider's payment id. */
  payment_id: string
  /** The key we sent with the refund. */
  receipt: string | null
  status: "pending" | "processed" | "failed"
}

/** One payment provider's side (ADR-003: one per provider). */
export type RefundStatusSource = {
  provider: string
  /** Medusa payment provider id, e.g. pp_razorpay_razorpay. */
  providerId: string
  paymentIdOf(data: Record<string, unknown> | null | undefined): string | undefined
  get(refundId: string): Promise<ProviderRefund>
  /** The refund made with this key on the payment, if there is one. */
  find(paymentId: string, receipt: string): Promise<ProviderRefund | null>
  /** The refund a webhook is about, once its signature is checked; null for anything else. It only names the refund: ask `get` how it stands. */
  fromWebhook(payload: { rawData: string | Buffer; headers: Record<string, unknown> }): ProviderRefund | null
}

/**
 * The key sent with a refund. A provider never takes a key twice, not even
 * after that refund failed, so each refund that failed at the provider moves
 * the row on to a new key (`rounds`). Retries of the same attempt keep the
 * same key, so money never moves twice.
 */
export const refundKey = (rowId: string, rounds: number) => (rounds > 0 ? `${rowId}_${rounds}` : rowId)
/** The row a key belongs to. */
export const rowOfKey = (key: string) => key.replace(/_\d+$/, "").slice(0, 64)

/** Thrown when the refund made with this key has failed at the provider: the next try needs a new key. */
export const REFUND_FAILED_AT_PROVIDER = "The payment provider couldn't complete this refund."

/**
 * Refunds waiting on the provider that are due to be asked about: hourly on
 * the first day, then every 6 hours. Most are settled by the webhook first.
 */
export const dueForCheck = (now: Date) => {
  const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000)
  return {
    provider_refund_id: { $ne: null },
    $or: [{ provider_checked_at: null }, { provider_checked_at: { $lte: ago(1) }, created_at: { $gte: ago(24) } }, { provider_checked_at: { $lte: ago(6) } }],
  }
}
/** Refunds asked about in one run. */
export const MAX_CHECKS = 20
