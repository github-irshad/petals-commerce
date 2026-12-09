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
  code: "CGST" | "SGST" | "IGST"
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
 * Splits a rate into CGST + SGST (delivery in the same state as the supplier)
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
    return [
      { rate_id: rateId, rate: half, code: "CGST", name: `CGST ${half}%` },
      { rate_id: rateId, rate: half, code: "SGST", name: `SGST ${half}%` },
    ]
  }

  return [
    { rate_id: rateId, rate: totalRate, code: "IGST", name: `IGST ${totalRate}%` },
  ]
}
