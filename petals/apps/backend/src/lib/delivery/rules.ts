import { z } from "@medusajs/framework/zod"

/*
 * Delivery rules (PRD §5 Delivery, decided 13 Dec 2026, board #195): flat
 * charges by zone and weight slab, editable per brand in admin
 * (brand_config.shipping_rules). Nothing about rates is hard-coded in code:
 * DEFAULT_SHIPPING_RULES only seeds a new brand and is what admin edits.
 *
 * Units: amounts in rupees (Medusa's INR amounts), weights in grams,
 * package sizes in centimetres, days are working days (Monday to Saturday).
 */

export const ZONES = ["local", "regional", "national", "special"] as const
export type Zone = (typeof ZONES)[number]

/** An Indian PIN code: six digits, first digit 1–8 (9 is the Army Postal Service). */
export const Pincode = z.string().trim().regex(/^[1-8]\d{5}$/, "Enter a 6-digit PIN code.")

const amount = z.number().min(0).max(10_000)
const days = z.number().int().min(0).max(30)

const Prefix = z.string().trim().regex(/^[1-8]\d{1,4}$/, "A prefix is 2 to 5 digits.")

const ZoneRate = z
  .object({
    /** Charge for a package up to one slab. */
    first_slab: amount,
    /** Charge for each further slab, or part of one. */
    extra_slab: amount,
    transit_days_min: days,
    transit_days_max: days,
  })
  .strict()
  .refine((r) => r.transit_days_min <= r.transit_days_max, "Transit days: the minimum can't be more than the maximum.")

export const ShippingRules = z
  .object({
    /** Who answers "can you deliver here, and when": `manual` = these rules. Courier providers plug in later (ADR-003). */
    provider: z.literal("manual").default("manual"),
    /** Weight slab size in grams; a package is charged per slab or part of one. */
    slab_g: z.number().int().min(100).max(5_000).default(500),
    /** Weight used for an item whose variant has no weight yet. */
    default_item_weight_g: z.number().int().min(10).max(30_000).default(500),
    /** Volumetric weight in kg = L × W × H (cm) ÷ this. */
    volumetric_divisor: z.number().int().min(1_000).max(10_000).default(5_000),
    /** Heavier packages can't be sent at these rates. */
    max_package_g: z.number().int().min(500).max(100_000).default(20_000),
    /** Where a seller with no pickup PIN code ships from (demo and test sellers). */
    fallback_origin_pincode: Pincode,
    zones: z.object({ local: ZoneRate, regional: ZoneRate, national: ZoneRate, special: ZoneRate }).strict(),
    /** Single PIN codes and PIN prefixes (2–5 digits) we don't deliver to. */
    blocked_pincodes: z.array(Pincode).max(5_000).default([]),
    blocked_prefixes: z.array(Prefix).max(500).default([]),
    /** Where we deliver but only prepaid: no cash on delivery (#117). */
    cod_blocked_pincodes: z.array(Pincode).max(5_000).default([]),
    cod_blocked_prefixes: z.array(Prefix).max(500).default([]),
    /** Couriers not to book for a PIN code or prefix (#117). */
    avoid_couriers: z
      .array(
        z
          .object({
            pincode: z.string().trim().regex(/^[1-8]\d{1,5}$/, "Use a PIN code or its first 2 to 5 digits."),
            courier: z.string().trim().min(2).max(60).regex(/^[^<>]*[A-Za-z0-9][^<>]*$/, "Enter the courier's name."),
          })
          .strict()
      )
      .max(2_000)
      .default([]),
  })
  .strict()

export type ShippingRulesType = z.infer<typeof ShippingRules>

/**
 * Starting rules for a brand. PLACEHOLDER rates (board #195 left the numbers
 * to be set against real courier costs): edit them in admin before launch.
 */
export const DEFAULT_SHIPPING_RULES: ShippingRulesType = {
  provider: "manual",
  slab_g: 500,
  default_item_weight_g: 500,
  volumetric_divisor: 5_000,
  max_package_g: 20_000,
  fallback_origin_pincode: "682001",
  zones: {
    local: { first_slab: 40, extra_slab: 15, transit_days_min: 1, transit_days_max: 2 },
    regional: { first_slab: 55, extra_slab: 20, transit_days_min: 2, transit_days_max: 4 },
    national: { first_slab: 70, extra_slab: 25, transit_days_min: 3, transit_days_max: 6 },
    special: { first_slab: 100, extra_slab: 35, transit_days_min: 5, transit_days_max: 9 },
  },
  blocked_pincodes: [],
  blocked_prefixes: [],
  cod_blocked_pincodes: [],
  cod_blocked_prefixes: [],
  avoid_couriers: [],
}

/** The brand's saved rules, or the defaults when none are saved or they no longer parse. */
export function parseShippingRules(saved: unknown): { rules: ShippingRulesType; usedDefaults: boolean } {
  if (saved && typeof saved === "object" && Object.keys(saved).length) {
    const parsed = ShippingRules.safeParse(saved)
    if (parsed.success) return { rules: parsed.data, usedDefaults: false }
  }
  return { rules: DEFAULT_SHIPPING_RULES, usedDefaults: true }
}
