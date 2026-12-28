import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { COMMISSION_MODULE } from "../modules/commission"
import type CommissionModuleService from "../modules/commission/service"

/*
 * Money rules (#266, #267): who pays for what, apart from the seller fees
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

/** Who pays one cost, in percent. We pay what is left. */
const Shares = z
  .object({ shopper: percent, seller: percent })
  .strict()
  .refine((s) => s.shopper + s.seller <= 100 + 1e-6, "The shopper's and the seller's shares can't add up to more than 100%.")

/** A package that is cancelled before it ships: the shopper gets everything back. */
const CancelCase = z
  .object({
    /** The seller still pays our commission and fixed fee. */
    keep_fees: z.boolean(),
    /** ₹ the seller pays us on top: a penalty, or a processing fee. */
    seller_charge: rupeeAmount(10_000),
  })
  .strict()

/** A package that shipped and came back, or never arrived. */
const ShippedCase = CancelCase.extend({
  /** The courier to the shopper. The shopper's share stays out of the delivery charge we refund. */
  forward: Shares,
  /** The courier back to the seller. The shopper's share comes off the refund. */
  return: Shares,
  /** What the payment provider keeps on the refunded payment. Online payments only. */
  gateway: Shares,
}).strict()

/** The cases of docs/lifecycles.md §4.1. */
export const CANCEL_CASES = ["shopper_cancelled", "seller_cancelled"] as const
export const UNDELIVERED_CASES = ["refused_prepaid", "not_reached_prepaid", "refused_cod", "courier_failed"] as const
export const RETURN_CASES = ["return_changed_mind", "return_fit", "return_seller_fault"] as const
export type CancelCaseId = (typeof CANCEL_CASES)[number]
export type ReturnCaseId = (typeof RETURN_CASES)[number]
export type ShippedCaseId = (typeof UNDELIVERED_CASES)[number] | ReturnCaseId

export const CaseRules = z
  .object({
    shopper_cancelled: CancelCase,
    seller_cancelled: CancelCase,
    refused_prepaid: ShippedCase,
    not_reached_prepaid: ShippedCase,
    refused_cod: ShippedCase,
    courier_failed: ShippedCase,
    return_changed_mind: ShippedCase,
    return_fit: ShippedCase,
    return_seller_fault: ShippedCase,
  })
  .strict()

/** What each cost is taken as when the real bill isn't known. */
export const CostRules = z
  .object({
    /** ₹ for a courier bringing one package back. */
    return_courier: rupeeAmount(10_000),
    /** The payment provider's charge, GST included, as a percent of the payment. */
    gateway_percent: z.number().min(0).max(10).refine(twoDecimals, "Use at most 2 decimals."),
    /** ₹ for our courier taking one package to the shopper. Only for the profit per order (#203); the shopper pays the delivery charge. */
    courier_out: rupeeAmount(10_000),
    /** ₹ of packaging we pay for per package (#203). */
    packaging: rupeeAmount(10_000),
    /** ₹ per order for what nobody bills us per order: hosting, SMS, handling returns (#203). */
    running: rupeeAmount(10_000),
  })
  .strict()

/** When sellers are paid (#121). */
export const PayoutRules = z
  .object({
    /** Days after delivery an order is paid out. Never before its return window has closed. */
    days_after_delivery: z.number().int().min(0).max(60),
  })
  .strict()

/** A cash on delivery package the shopper refused (#271). */
export const RefusalRules = z
  .object({
    /** Its courier cost goes on their next order. Only for orders placed while this is on, and collected only while it is on. */
    charge_next_order: z.boolean(),
  })
  .strict()

export const MoneyRulesSchema = z.object({ discounts: DiscountRules, cases: CaseRules, costs: CostRules, payouts: PayoutRules, refusals: RefusalRules }).strict()
export type MoneyRules = z.infer<typeof MoneyRulesSchema>
export type ShippedCaseRule = z.infer<typeof ShippedCase>

/**
 * In force until a version is published. Placeholders for the seller demo
 * (Irshad, 27 Dec 2026): the 10% limit, the ₹999 minimum, a change of mind
 * and a prepaid refusal (the shopper pays), a refused cash on delivery parcel
 * (we and the seller share it) and a courier failure (full refund) are
 * Irshad's; the rest are suggestions or the 12 Dec 2026 table, not confirmed.
 */
export const STARTING_MONEY_VERSION = "demo-2026-12"
const nobody = { shopper: 0, seller: 0 }
const shopper = { shopper: 100, seller: 0 }
const seller = { shopper: 0, seller: 100 }
const shared = { shopper: 0, seller: 50 }
const noFees = { keep_fees: false, seller_charge: 0 }
export const STARTING_MONEY_RULES: MoneyRules = {
  discounts: { platform_share_percent: 100, max_percent: 10, influencer_min_cart_value: 999 },
  cases: {
    shopper_cancelled: noFees,
    seller_cancelled: noFees,
    refused_prepaid: { ...noFees, forward: shopper, return: shopper, gateway: shopper },
    not_reached_prepaid: { ...noFees, forward: shopper, return: nobody, gateway: nobody },
    refused_cod: { ...noFees, forward: shared, return: shared, gateway: nobody },
    courier_failed: { ...noFees, forward: nobody, return: nobody, gateway: nobody },
    return_changed_mind: { ...noFees, forward: shopper, return: shopper, gateway: shopper },
    return_fit: { ...noFees, forward: shopper, return: seller, gateway: nobody },
    return_seller_fault: { keep_fees: true, seller_charge: 0, forward: seller, return: seller, gateway: nobody },
  },
  costs: { return_courier: 80, gateway_percent: 2.36, courier_out: 75, packaging: 0, running: 40 },
  payouts: { days_after_delivery: 7 },
  // Off until a lawyer has checked it (#271).
  refusals: { charge_next_order: false },
}

/** Orders placed before the rules existed were sold with nothing taken off a refund, so nothing is. */
const BEFORE_MONEY_RULES: MoneyRules = {
  ...STARTING_MONEY_RULES,
  cases: {
    ...STARTING_MONEY_RULES.cases,
    refused_prepaid: { ...STARTING_MONEY_RULES.cases.refused_prepaid, forward: nobody, return: nobody, gateway: nobody },
    return_changed_mind: { ...STARTING_MONEY_RULES.cases.return_changed_mind, return: seller, gateway: nobody },
  },
}

/** Rules as stored, with the starting value for any part added after they were written. */
export function readMoneyRules(stored: unknown): MoneyRules {
  const s = (stored ?? {}) as Partial<MoneyRules>
  return {
    discounts: { ...STARTING_MONEY_RULES.discounts, ...(s.discounts ?? {}) },
    cases: { ...STARTING_MONEY_RULES.cases, ...(s.cases ?? {}) },
    costs: { ...STARTING_MONEY_RULES.costs, ...(s.costs ?? {}) },
    payouts: { ...STARTING_MONEY_RULES.payouts, ...(s.payouts ?? {}) },
    refusals: { ...STARTING_MONEY_RULES.refusals, ...(s.refusals ?? {}) },
  }
}

/** The rules a placed order keeps, from its order terms. */
export const orderMoneyRules = (terms: { money_rules?: unknown } | null | undefined) => (terms?.money_rules ? readMoneyRules(terms.money_rules) : BEFORE_MONEY_RULES)

export type MoneyTable = { version: string; effective_from: string | null; rules: MoneyRules }

/** The money rules in force at a moment (default: now). */
export async function moneyRulesAt(container: MedusaContainer, at: Date = new Date()): Promise<MoneyTable> {
  const row = await (container.resolve(COMMISSION_MODULE) as CommissionModuleService).moneyVersionAt(at)
  if (!row) return { version: STARTING_MONEY_VERSION, effective_from: null, rules: STARTING_MONEY_RULES }
  return { version: row.id, effective_from: new Date(row.effective_from).toISOString(), rules: readMoneyRules(row.rules) }
}
