/**
 * Batch rules (board #110, docs/lifecycles.md §11): shelf life, what is on
 * sale, and first-expiry-first-out. Pure functions, shared by the routes,
 * the daily job and (from Sprint 5) order fulfilment.
 */
export type BatchStatus = "live" | "off_sale" | "expired" | "recalled"
export type BatchRow = { id: string; batch_number: string; expires_at: Date | string; quantity: number; status: BatchStatus }

/** "2028-02" → the last millisecond of February 2028 (UTC). */
export function endOfMonth(month: string): Date {
  const [y, m] = month.split("-").map(Number)
  return new Date(Date.UTC(y, m, 1) - 1)
}

/** Whole months of shelf life left (0 once expired). */
export function monthsLeft(expiresAt: Date | string, now = new Date()): number {
  const e = new Date(expiresAt)
  const months = (e.getUTCFullYear() - now.getUTCFullYear()) * 12 + (e.getUTCMonth() - now.getUTCMonth())
  return Math.max(0, e.getTime() < now.getTime() ? 0 : months)
}

/** What a live or off-sale batch should be now; recalled stays recalled. */
export function statusNow(b: Pick<BatchRow, "expires_at" | "status">, minMonths: number, now = new Date()): BatchStatus {
  if (b.status === "recalled") return "recalled"
  if (new Date(b.expires_at).getTime() <= now.getTime()) return "expired"
  return monthsLeft(b.expires_at, now) < minMonths ? "off_sale" : "live"
}

/** Variant stock: the sum of on-sale batches. */
export const onSaleQuantity = (batches: BatchRow[]) => batches.filter((b) => b.status === "live").reduce((n, b) => n + b.quantity, 0)

/**
 * First-expiry-first-out: which batches to take `quantity` units from.
 * Throws when on-sale batches can't cover it.
 */
export function allocateFefo(batches: BatchRow[], quantity: number): { batch_id: string; batch_number: string; quantity: number }[] {
  const out: { batch_id: string; batch_number: string; quantity: number }[] = []
  let left = quantity
  const live = batches
    .filter((b) => b.status === "live" && b.quantity > 0)
    .sort((a, b) => new Date(a.expires_at).getTime() - new Date(b.expires_at).getTime() || a.batch_number.localeCompare(b.batch_number))
  for (const b of live) {
    if (left <= 0) break
    const take = Math.min(left, b.quantity)
    out.push({ batch_id: b.id, batch_number: b.batch_number, quantity: take })
    left -= take
  }
  if (left > 0) throw new Error(`Only ${quantity - left} of ${quantity} units are on sale.`)
  return out
}

/** "MM/YYYY" of the on-sale batch that ships first (first expiry, first out), or null. */
export function nextBestBefore(p: { variants?: { batches?: { expires_at: string | Date; quantity: number; status: string }[] | null }[] | null }) {
  const live = (p.variants ?? []).flatMap((v) => v?.batches ?? []).filter((b) => b && b.status === "live" && b.quantity > 0)
  if (!live.length) return null
  const first = live.map((b) => new Date(b.expires_at)).sort((a, b) => a.getTime() - b.getTime())[0]
  return `${String(first.getUTCMonth() + 1).padStart(2, "0")}/${first.getUTCFullYear()}`
}
