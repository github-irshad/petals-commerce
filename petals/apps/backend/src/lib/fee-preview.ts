/**
 * "You get" preview for Seller Centre (board #108), from the launch fee
 * decision (PRD §5 Seller fees, D3, 13 Dec 2026): 12% commission on the
 * selling price, ₹20 per package, 18% GST on both, deducted from the payout.
 * A preview only: the commission engine (#119) will read the fee rules in
 * force, per category, and replace these launch defaults. TCS is not shown.
 *
 * Example: ₹1,550 → fees ₹243.08 incl. GST → you get ₹1,306.92.
 */
export const LAUNCH_FEES = { commission_rate: 0.12, fixed_fee: 20, gst_on_fees: 0.18 }

const round2 = (n: number) => Math.round(n * 100) / 100

export function feePreview(price: number, fees = LAUNCH_FEES) {
  const base = price * fees.commission_rate + fees.fixed_fee
  const total = round2(base * (1 + fees.gst_on_fees))
  return { fees: total, you_get: round2(price - total) }
}
