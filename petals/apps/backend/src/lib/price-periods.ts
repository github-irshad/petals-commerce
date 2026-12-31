/*
 * The old price next to a sale price (#280): E-Commerce Rules, rule 4(13).
 * It must be the lowest price in the 30 days before the reduction. Pure
 * rules, no database.
 */
export const PRIOR_PRICE_DAYS = 30
const WINDOW_MS = PRIOR_PRICE_DAYS * 86_400_000

/** A variant's price on the shop now; `amount` is null while it isn't on the shop. */
export type Offer = { variant_id: string; amount: number | null; on_sale: boolean }
export type Period = { id: string; amount: number; on_sale: boolean; from: Date; to: Date | null }

/**
 * The old price a sale starting (or deepening) at `at` may show, or null when
 * there is none or it isn't higher. `history` is oldest first.
 *
 * A sale that was only interrupted (the product went back to review and
 * returned at the same sale price) counts from when it first began. Any other
 * price in between ends that sale, so a second sale soon after a first one is
 * compared with the first one's price.
 */
export function priorPrice(history: Period[], amount: number, at: Date): number | null {
  let began = at.getTime()
  for (const p of [...history].reverse()) {
    const to = p.to?.getTime() ?? at.getTime()
    if (!p.on_sale || p.amount !== amount || began - to > WINDOW_MS) break
    began = p.from.getTime()
  }
  const before = history.filter((p) => p.from.getTime() < began && (p.to?.getTime() ?? at.getTime()) > began - WINDOW_MS).map((p) => p.amount)
  const lowest = before.length ? Math.min(...before) : null
  return lowest !== null && lowest > amount ? lowest : null
}

/** What to write when the price seen at `at` is `offer`: the open row to close and the one to open. */
export function nextPeriod(history: Period[], offer: Offer, at: Date): { close?: string; open?: { amount: number; on_sale: boolean; prior_amount: number | null } } {
  // Read before a change that is already written down: the later one stands.
  if (history.some((p) => Math.max(p.from.getTime(), p.to?.getTime() ?? 0) > at.getTime())) return {}
  const current = history.find((p) => !p.to)
  if (current && offer.amount === current.amount && offer.on_sale === current.on_sale) return {}
  return {
    ...(current ? { close: current.id } : {}),
    ...(offer.amount !== null
      ? { open: { amount: offer.amount, on_sale: offer.on_sale, prior_amount: offer.on_sale ? priorPrice(history, offer.amount, at) : null } }
      : {}),
  }
}
