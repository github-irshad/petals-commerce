import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { COMMISSION_MODULE } from "../modules/commission"
import type CommissionModuleService from "../modules/commission/service"

/*
 * Money rules (#266): who pays for what, apart from the seller fees
 * (src/lib/fees.ts). One versioned document, published in admin and never
 * edited. Each seller order keeps a copy in its order terms, and everything
 * worked out later reads that copy, never today's rules.
 */

const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6
const percent = z.number().min(0).max(100).refine(twoDecimals, "Use at most 2 decimals.")
const rupeeAmount = (max: number) => z.number().min(0).max(max).refine(twoDecimals, "Use at most 2 decimals.")

export const MAX_MIN_CART_VALUE = 1_000_000

export const DiscountRules = z
  .object({
    /** Our share of a coupon's discount: 100 = we pay all of it, 0 = the seller does. A coupon can set its own. */
    platform_share_percent: percent,
    /** The most we pay for coupons, as a percent of the items' value before the coupon. */
    max_percent: percent,
    /** The smallest cart (items before the coupon, no delivery) an influencer code works on. A code can set its own. */
    influencer_min_cart_value: rupeeAmount(MAX_MIN_CART_VALUE),
  })
  .strict()

export const MoneyRulesSchema = z.object({ discounts: DiscountRules }).strict()
export type MoneyRules = z.infer<typeof MoneyRulesSchema>

/**
 * In force until a version is published. Placeholders for the seller demo
 * (Irshad, 27 Dec 2026): the 10% limit and the ₹999 minimum are Irshad's,
 * the rest are suggestions nobody has confirmed yet.
 */
export const STARTING_MONEY_VERSION = "demo-2026-12"
export const STARTING_MONEY_RULES: MoneyRules = {
  discounts: { platform_share_percent: 100, max_percent: 10, influencer_min_cart_value: 999 },
}

/** Rules as stored, with the starting value for any part added after they were written. */
export function readMoneyRules(stored: unknown): MoneyRules {
  const s = (stored ?? {}) as Partial<MoneyRules>
  return { discounts: { ...STARTING_MONEY_RULES.discounts, ...(s.discounts ?? {}) } }
}

export type MoneyTable = { version: string; effective_from: string | null; rules: MoneyRules }

/** The money rules in force at a moment (default: now). */
export async function moneyRulesAt(container: MedusaContainer, at: Date = new Date()): Promise<MoneyTable> {
  const row = await (container.resolve(COMMISSION_MODULE) as CommissionModuleService).moneyVersionAt(at)
  if (!row) return { version: STARTING_MONEY_VERSION, effective_from: null, rules: STARTING_MONEY_RULES }
  return { version: row.id, effective_from: new Date(row.effective_from).toISOString(), rules: readMoneyRules(row.rules) }
}
