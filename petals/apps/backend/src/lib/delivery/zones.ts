import type { ShippingRulesType, Zone } from "./rules"

/*
 * Delivery zone from the pickup PIN code to the delivery PIN code, read from
 * the PIN code itself (no courier yet; ADR-006):
 * - local: same first 3 digits (same sorting district, about the same city)
 * - regional: same postal circle (first 2 digits, grouped as India Post's
 *   circles: about the same state)
 * - special: into or out of an area couriers charge more for (checked first)
 * - national: everything else
 */

/** North-East (78, 79), Jammu & Kashmir and Ladakh (18, 19), Sikkim (737), Andaman & Nicobar (744), Lakshadweep (68255). */
export const SPECIAL_AREA_PREFIXES = ["18", "19", "78", "79", "737", "744", "68255"] as const

const VALID = /^[1-8]\d{5}$/

// India Post postal circles by the first two PIN digits.
const CIRCLES: [from: number, to: number, circle: string][] = [
  [11, 11, "DL"], [12, 13, "HR"], [14, 16, "PB"], [17, 17, "HP"], [18, 19, "JK"],
  [20, 28, "UP"], [30, 34, "RJ"], [36, 39, "GJ"], [40, 44, "MH"], [45, 48, "MP"],
  [49, 49, "CG"], [50, 50, "TG"], [51, 53, "AP"], [56, 59, "KA"], [60, 64, "TN"],
  [67, 69, "KL"], [70, 74, "WB"], [75, 77, "OD"], [78, 78, "AS"], [79, 79, "NE"],
  [80, 85, "BR"],
]

/** The postal circle of a PIN code (about its state). */
export function postalCircle(pin: string): string {
  const two = Number(pin.slice(0, 2))
  return CIRCLES.find(([a, b]) => two >= a && two <= b)?.[2] ?? pin.slice(0, 2)
}

export const isSpecialArea = (pin: string) => SPECIAL_AREA_PREFIXES.some((p) => pin.startsWith(p))

/** False for malformed PIN codes and those admin blocked. */
export function isServiceable(pin: string, rules: ShippingRulesType): boolean {
  if (!VALID.test(pin)) return false
  if (rules.blocked_pincodes.includes(pin)) return false
  return !rules.blocked_prefixes.some((p) => pin.startsWith(p))
}

/** Whether cash on delivery is offered at a PIN code we deliver to (#117). */
export const takesCod = (pin: string, rules: ShippingRulesType) => !rules.cod_blocked_pincodes.includes(pin) && !rules.cod_blocked_prefixes.some((p) => pin.startsWith(p))

export function zoneFor(fromPin: string, toPin: string): Zone {
  // Into or out of a special area (Kochi → Lakshadweep shares "682" but is an island).
  if (isSpecialArea(fromPin) !== isSpecialArea(toPin)) return "special"
  if (fromPin.slice(0, 3) === toPin.slice(0, 3)) return "local"
  if (postalCircle(fromPin) === postalCircle(toPin)) return "regional"
  if (isSpecialArea(fromPin) || isSpecialArea(toPin)) return "special"
  return "national"
}
