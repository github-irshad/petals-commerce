import type { PackageCancel, PackageStatus, RefundBreakdown } from "@lib/data/my-orders"
import { formatInr } from "@modules/ui"

/** Badge colours per package status (design canvas "Account" orders). */
export const BADGE: Record<PackageStatus, string> = {
  placed: "bg-ink text-surface-100",
  accepted: "bg-ink text-surface-100",
  packed: "bg-ink text-surface-100",
  shipped: "bg-ink text-surface-100",
  delivered: "bg-[#e3eee6] text-[#2f6b45]",
  return_requested: "bg-surface-200 text-ink",
  returned: "bg-surface-200 text-ink",
  cancelled: "bg-[#f4e3e0] text-[#a33a2e]",
  // Courier steps (#91)
  out_for_delivery: "bg-ink text-surface-100",
  delivery_failed: "bg-surface-200 text-cognac",
  rto: "bg-surface-200 text-cognac",
  rto_delivered: "bg-surface-200 text-ink",
  lost_or_damaged: "bg-[#f4e3e0] text-[#a33a2e]",
}

/** "23 Dec 2026" from an ISO time, in India time. */
export const dateIn = (iso: string | null | undefined, year = true) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "Asia/Kolkata" }) : ""

/** "26 Dec" from an IST calendar date (yyyy-mm-dd). */
export const dayIn = (ymd: string | null | undefined) =>
  ymd ? new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) : ""

/** "₹1,000 for the items, less ₹80 courier back", or null when nothing was added or taken off. */
export function refundSum(b: RefundBreakdown | null | undefined) {
  if (!b || (!b.delivery && !b.return_courier && !b.gateway)) return null
  const less = [b.return_courier ? `${formatInr(b.return_courier)} courier back` : null, b.gateway ? `${formatInr(b.gateway)} payment charge` : null].filter(Boolean)
  return `${formatInr(b.items)} for the items${b.delivery ? ` and ${formatInr(b.delivery)} for delivery` : ""}${less.length ? `, less ${less.join(" and ")}` : ""}`
}

/** What the shopper is told about a cancellation and its refund, or null. */
export function cancelNote(cancel: PackageCancel | null | undefined, cod: boolean): string | null {
  if (!cancel?.status) return null
  if (cancel.status === "requested") return "You asked us to cancel this package. We'll let you know once it's decided."
  if (cancel.status === "rejected") return `We couldn't cancel this package${cancel.note ? `: ${cancel.note}` : "."} You can refuse the delivery or return it after it arrives.`
  const why = cancel.reason ? ` · ${cancel.reason}` : ""
  if (cod || !cancel.refund) return `Cancelled${why}. Nothing to pay.`
  return `Cancelled${why}. ${cancel.refund.label}: ${formatInr(cancel.refund.amount)} to your original payment method.`
}

/** The refund of a paid package that never arrived (#268), or null. A refund our team is still checking shows no amount. */
export function undeliveredNote(cancel: PackageCancel | null | undefined): string | null {
  const r = cancel?.undelivered_refund
  if (!r) return null
  if (!r.amount) return "We're checking your refund for this package."
  const sum = refundSum(r.breakdown)
  return `${r.label}: ${formatInr(r.amount)} to your original payment method${sum ? ` (${sum})` : ""}.`
}
