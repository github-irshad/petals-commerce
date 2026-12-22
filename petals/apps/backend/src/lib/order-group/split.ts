import { splitGst, normaliseState } from "../../modules/gst-tax/gst"

/*
 * Pure planning for the seller-order split (ADR-004, ADR-007): which lines go
 * to which seller, how the delivery charge and its tax are shared out, and how
 * the payment is allocated. No database access, so it is unit tested.
 */

export type SplitLine = { id: string; product_id?: string | null }
export type SellerOf = (productId: string | null | undefined) => { seller_id: string | null; state: string | null }

/** Lines grouped by seller, in the order they first appear. Lines with no seller form their own group. */
export function groupLinesBySeller<T extends SplitLine>(lines: T[], sellerOf: SellerOf) {
  const groups = new Map<string, { seller_id: string | null; state: string | null; lines: T[] }>()
  for (const line of lines) {
    const s = sellerOf(line.product_id)
    const key = s.seller_id ?? "none"
    const g = groups.get(key) ?? { seller_id: s.seller_id, state: s.state, lines: [] }
    g.lines.push(line)
    groups.set(key, g)
  }
  return [...groups.values()]
}

const paise = (n: number) => Math.round(n * 100)
const rupees = (p: number) => p / 100

/**
 * Shares `total` (rupees) by `weights`, in whole paise; the last share takes
 * the rounding so the shares always add up to the total. Zero weights fall
 * back to equal shares.
 */
export function shareOut(total: number, weights: number[]): number[] {
  if (!weights.length) return []
  const sum = weights.reduce((a, w) => a + Math.max(0, w), 0)
  const ws = sum > 0 ? weights.map((w) => Math.max(0, w)) : weights.map(() => 1)
  const wsum = ws.reduce((a, w) => a + w, 0)
  const totalP = paise(total)
  const shares = ws.map((w) => Math.floor((totalP * w) / wsum))
  shares[shares.length - 1] += totalP - shares.reduce((a, s) => a + s, 0)
  return shares.map(rupees)
}

export type TaxLineInput = { code: string; rate: number; description?: string | null; tax_rate_id?: string | null; provider_id?: string | null }

/**
 * Tax lines for one seller's share of the delivery charge (#196): the same
 * total rate as the bag's delivery tax, split CGST + SGST/UTGST or IGST by
 * that seller's state against the delivery state.
 */
export function sellerShippingTaxLines(bagLines: TaxLineInput[], sellerState: string | null, destination: string | null): TaxLineInput[] {
  const total = Math.round(bagLines.reduce((a, l) => a + Number(l.rate || 0), 0) * 10000) / 10000
  if (total <= 0) return []
  const first = bagLines[0]
  return splitGst(total, normaliseState(sellerState), normaliseState(destination), first?.tax_rate_id ?? undefined).map((l) => ({
    code: l.code,
    rate: l.rate,
    description: l.name,
    tax_rate_id: first?.tax_rate_id ?? null,
    provider_id: first?.provider_id ?? null,
  }))
}

/** Allocations that add up exactly to the payment: each order's own total, the last one taking any rounding. */
export function allocate(paymentTotal: number, orderTotals: number[]): number[] {
  if (!orderTotals.length) return []
  const p = orderTotals.map(paise)
  p[p.length - 1] += paise(paymentTotal) - p.reduce((a, x) => a + x, 0)
  return p.map(rupees)
}
