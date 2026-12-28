/** What a ledger row is for. All but `payout` and `adjustment` come from an order's settlement (src/lib/payouts/settlement.ts). */
export const LEDGER_TYPES = ["sale", "delivery", "commission", "fixed_fee", "gst_on_fees", "tcs", "refund", "delivery_cost", "return_courier", "gateway", "penalty", "adjustment", "payout"] as const
export type LedgerType = (typeof LEDGER_TYPES)[number]

export const PAYOUT_STATUSES = ["scheduled", "processing", "paid", "failed"] as const
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number]
