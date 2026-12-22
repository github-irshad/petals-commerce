/**
 * Pure GST maths, kept apart from the Medusa provider so it can be unit tested.
 *
 * Rates come from the tax rates stored in the Tax Module (editable in admin),
 * never from code. A rate can carry a price slab in its metadata:
 *   slab_threshold         per-unit value before tax, in INR (e.g. 2500)
 *   slab_rate_at_or_below  rate used when the unit value is at or below it (e.g. 5)
 * and `rate` itself is the rate above the threshold (e.g. 18).
 */

export type GstRateInput = {
  id?: string
  rate: number | null
  code?: string | null
  name: string
  metadata?: Record<string, unknown> | null
}

export type GstLine = {
  rate_id?: string
  rate: number
  code: "CGST" | "SGST" | "UTGST" | "IGST"
  name: string
}

/** Normalises "in-kl", "IN-KL" or "kl" to "KL". Returns null when unknown. */
export function normaliseState(code?: string | null): string | null {
  if (!code) {
    return null
  }
  const trimmed = code.trim().toUpperCase().replace(/^IN-/, "")
  return /^[A-Z]{2}$/.test(trimmed) ? trimmed : null
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null
  }
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/**
 * The GST rate (percent) for one unit.
 * When prices include tax, the value before tax is worked out at the lower
 * slab rate: if that value is within the threshold, the lower rate applies.
 */
export function resolveRate(
  rate: GstRateInput,
  unitPrice: number,
  pricesIncludeTax: boolean
): number {
  const above = toNumber(rate.rate) ?? 0
  const threshold = toNumber(rate.metadata?.slab_threshold)
  const below = toNumber(rate.metadata?.slab_rate_at_or_below)

  if (threshold === null || below === null) {
    return above
  }

  const valueBeforeTax = pricesIncludeTax
    ? unitPrice / (1 + below / 100)
    : unitPrice

  // Round to paise so 2625.00 / 1.05 lands exactly on 2500.
  const rounded = Math.round(valueBeforeTax * 100) / 100
  return rounded <= threshold ? below : above
}

/**
 * Union territories without their own legislature charge UTGST instead of
 * SGST on supplies within them (UTGST Act 2017): Chandigarh, Dadra and Nagar
 * Haveli and Daman and Diu, Lakshadweep, Andaman and Nicobar, Ladakh.
 */
const UTGST_TERRITORIES = new Set(["CH", "DH", "LD", "AN", "LA"])

/** "SGST", or "UTGST" in a union territory without a legislature. */
function stateTax(state: string): "SGST" | "UTGST" {
  return UTGST_TERRITORIES.has(state) ? "UTGST" : "SGST"
}

/**
 * Splits a rate into CGST + SGST/UTGST (delivery in the same state as the supplier)
 * or IGST (another state, or the state is not known yet). The total rate is
 * the same either way, so cart totals do not change when the address does.
 */
export function splitGst(
  totalRate: number,
  originState: string | null,
  destinationState: string | null,
  rateId?: string
): GstLine[] {
  if (totalRate <= 0) {
    return []
  }

  if (originState && destinationState && originState === destinationState) {
    const half = totalRate / 2
    const local = stateTax(destinationState)
    return [
      { rate_id: rateId, rate: half, code: "CGST", name: `CGST ${half}%` },
      { rate_id: rateId, rate: half, code: local, name: `${local} ${half}%` },
    ]
  }

  return [
    { rate_id: rateId, rate: totalRate, code: "IGST", name: `IGST ${totalRate}%` },
  ]
}

/** One part of a charge and the state it is supplied from (e.g. one seller's package). */
export type OriginShare = { origin: string | null; weight: number }

/**
 * Splits one charge that covers several suppliers, such as a bag's delivery
 * made of one package per seller (#196). Each part is taxed by its own
 * origin: the same-state share as CGST + SGST (or UTGST) and the rest as IGST, weighted
 * by each part's amount. The total rate never changes.
 */
export function splitGstByShares(
  totalRate: number,
  shares: OriginShare[],
  destinationState: string | null,
  rateId?: string
): GstLine[] {
  const parts = shares.filter((s) => s.weight > 0)
  const total = parts.reduce((sum, s) => sum + s.weight, 0)
  if (totalRate <= 0 || !parts.length || total <= 0) {
    return splitGst(totalRate, parts[0]?.origin ?? null, destinationState, rateId)
  }
  const sameWeight = parts
    .filter((s) => s.origin && destinationState && s.origin === destinationState)
    .reduce((sum, s) => sum + s.weight, 0)
  if (sameWeight === 0) {
    return splitGst(totalRate, null, destinationState, rateId)
  }
  if (sameWeight === total) {
    return splitGst(totalRate, destinationState, destinationState, rateId)
  }
  const round = (n: number) => Math.round(n * 10000) / 10000
  const half = round((totalRate * sameWeight) / total / 2)
  const igst = round(totalRate - half * 2)
  const local = stateTax(destinationState ?? "")
  return [
    { rate_id: rateId, rate: half, code: "CGST", name: `CGST ${half}%` },
    { rate_id: rateId, rate: half, code: local, name: `${local} ${half}%` },
    { rate_id: rateId, rate: igst, code: "IGST", name: `IGST ${igst}%` },
  ]
}

/**
 * Supply origins worked out on the server (src/workflows/hooks/gst-origin.ts)
 * and passed to the provider as additional_context.sbm_gst.
 */
export type GstOrigins = {
  /** line item id → the selling seller's state */
  items: Record<string, string | null>
  /** shipping method id → each package's state and delivery charge */
  shipping: Record<string, OriginShare[]>
}
