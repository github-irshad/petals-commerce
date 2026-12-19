import type { ShippingRulesType, Zone } from "./rules"
import { isServiceable, zoneFor } from "./zones"

/*
 * Who answers "can this package reach this PIN code, how fast, and at what
 * charge". Code asks a DeliveryProvider, never a courier directly (ADR-003):
 * `manual` reads the brand's own rules today; courier providers (board #117,
 * Seller S3) implement the same interface and can run side by side.
 */

export type PackageItem = {
  quantity: number
  /** Grams; null when the variant has no weight yet. */
  weight?: number | null
  /** Centimetres. */
  length?: number | null
  width?: number | null
  height?: number | null
}

export type QuoteInput = { from_pincode: string; to_pincode: string; weight_g: number }

export type DeliveryQuote =
  | { deliverable: true; zone: Zone; amount: number; chargeable_weight_g: number; transit_days_min: number; transit_days_max: number }
  | { deliverable: false; reason: "not_serviced" | "too_heavy" }

export interface DeliveryProvider {
  id: string
  quote(input: QuoteInput): Promise<DeliveryQuote>
}

const positive = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n) && n > 0

/** Package weight in grams: per item the higher of actual and volumetric weight, times quantity. */
export function packageWeight(items: PackageItem[], rules: ShippingRulesType): number {
  let total = 0
  for (const item of items) {
    const actual = positive(item.weight) ? item.weight : rules.default_item_weight_g
    const volumetric =
      positive(item.length) && positive(item.width) && positive(item.height)
        ? ((item.length * item.width * item.height) / rules.volumetric_divisor) * 1000
        : 0
    total += Math.max(actual, volumetric) * Math.max(1, Math.floor(item.quantity))
  }
  return Math.ceil(total)
}

export function manualDeliveryProvider(rules: ShippingRulesType): DeliveryProvider {
  return {
    id: "manual",
    async quote({ from_pincode, to_pincode, weight_g }) {
      if (!isServiceable(to_pincode, rules)) return { deliverable: false, reason: "not_serviced" }
      if (weight_g > rules.max_package_g) return { deliverable: false, reason: "too_heavy" }
      const zone = zoneFor(from_pincode, to_pincode)
      const rate = rules.zones[zone]
      const slabs = Math.max(1, Math.ceil(weight_g / rules.slab_g))
      return {
        deliverable: true,
        zone,
        amount: rate.first_slab + (slabs - 1) * rate.extra_slab,
        chargeable_weight_g: slabs * rules.slab_g,
        transit_days_min: rate.transit_days_min,
        transit_days_max: rate.transit_days_max,
      }
    },
  }
}

export function deliveryProviderFor(rules: ShippingRulesType): DeliveryProvider {
  switch (rules.provider) {
    case "manual":
      return manualDeliveryProvider(rules)
  }
}
