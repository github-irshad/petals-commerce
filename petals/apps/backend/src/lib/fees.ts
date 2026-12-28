import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { COMMISSION_MODULE } from "../modules/commission"
import type CommissionModuleService from "../modules/commission/service"

/*
 * Seller fees (#119, PRD §5 Seller fees): the one place they are worked out.
 * The products table, the add-product preview, the order page and later the
 * payout and fee invoice all use `workOutFees`, so the same sale always gives
 * the same figures.
 *
 * Example at launch: ₹1,550 → ₹232.50 + ₹20, plus 18% GST = ₹297.95 → you get ₹1,252.05.
 */

/** GST on our fees. Follows the law, not the fee version (PRD §5). A CA to confirm (#126). */
export const FEE_GST_PERCENT = 18

/**
 * TCS under GST: 0.5% of the taxable value on the seller's own invoice, taken
 * from the payout and paid to the government in the seller's name. Follows
 * the law, like FEE_GST_PERCENT. A CA to confirm the rate and the base (#126).
 */
export const TCS_PERCENT = 0.5

const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6
const money = (max: number) => z.number().min(0).max(max).refine(twoDecimals, "Use at most 2 decimals.")

/** Items priced up to and including `up_to` (₹, what the shopper pays for one); null on the last band means any price above. */
const FeeBand = z.object({ up_to: money(10_000_000).nullable(), percent: money(50), fixed_fee: money(1000) }).strict()

const Bands = z
  .array(FeeBand)
  .min(1)
  .max(10)
  .superRefine((bands, ctx) => {
    bands.forEach((b, i) => {
      const last = i === bands.length - 1
      if (last !== (b.up_to === null)) ctx.addIssue({ code: "custom", path: [i, "up_to"], message: last ? "The last price band must have no upper limit." : "Only the last price band can have no upper limit." })
      const prev = i ? bands[i - 1].up_to : 0
      if (b.up_to !== null && prev !== null && b.up_to <= prev) ctx.addIssue({ code: "custom", path: [i, "up_to"], message: "Each price band must end above the one before it." })
    })
  })

export const FeeRulesSchema = z
  .object({
    /** For every category without its own bands. */
    base: Bands,
    /** A category's own fees; they also cover its sub-categories that have none. */
    categories: z.array(z.object({ category_id: z.string().trim().min(1).max(60), bands: Bands }).strict()).max(200),
  })
  .strict()
  .superRefine((r, ctx) => {
    const seen = new Set<string>()
    r.categories.forEach((c, i) => {
      if (seen.has(c.category_id)) ctx.addIssue({ code: "custom", path: ["categories", i, "category_id"], message: "This category is listed twice." })
      seen.add(c.category_id)
    })
  })

export type FeeBand = z.infer<typeof FeeBand>
export type FeeRules = z.infer<typeof FeeRulesSchema>

/**
 * The launch fees, in force until a version is published in admin (Seller fees).
 * 15% since 27 Dec 2026; orders frozen under "launch-2026-12" keep their 12% (#198).
 */
export const LAUNCH_FEE_VERSION = "launch-2026-12-27"
export const LAUNCH_FEE_RULES: FeeRules = { base: [{ up_to: null, percent: 15, fixed_fee: 20 }], categories: [] }

export type FeeTable = { version: string; effective_from: string | null; rules: FeeRules }

/** The fee table in force at a moment (default: now). */
export async function feeTableAt(container: MedusaContainer, at: Date = new Date()): Promise<FeeTable> {
  const row = await (container.resolve(COMMISSION_MODULE) as CommissionModuleService).versionAt(at)
  if (!row) return { version: LAUNCH_FEE_VERSION, effective_from: null, rules: LAUNCH_FEE_RULES }
  return { version: row.id, effective_from: new Date(row.effective_from).toISOString(), rules: row.rules as unknown as FeeRules }
}

export type CategoryParents = Map<string, string | null>

/** Every category's parent, in one query: a category without its own fees uses its parent's. */
export async function categoryParents(container: MedusaContainer): Promise<CategoryParents> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "product_category", fields: ["id", "parent_category_id"] })
  return new Map((data as { id: string; parent_category_id: string | null }[]).map((c) => [c.id, c.parent_category_id ?? null]))
}

const MAX_DEPTH = 10

export type FeeRate = { percent: number; fixed_fee: number }

/**
 * The rate for one item at this price. The closest category with its own fees
 * wins; a product in several categories takes the closest match among them
 * (then the lower category id, so the answer never depends on query order).
 */
export function feeRate(rules: FeeRules, parents: CategoryParents, categoryIds: string[], unitPrice: number): FeeRate {
  const own = new Map(rules.categories.map((c) => [c.category_id, c.bands]))
  let best: { depth: number; bands: FeeBand[] } | null = null
  for (const id of [...categoryIds].sort()) {
    let current: string | null = id
    for (let depth = 0; current && depth < MAX_DEPTH; depth++) {
      const bands = own.get(current)
      if (bands) {
        if (!best || depth < best.depth) best = { depth, bands }
        break
      }
      current = parents.get(current) ?? null
    }
  }
  const bands = best?.bands ?? rules.base
  const band = bands.find((b) => b.up_to === null || unitPrice <= b.up_to) ?? bands[bands.length - 1]
  return { percent: band.percent, fixed_fee: band.fixed_fee }
}

const paise = (n: number) => Math.round((n + Number.EPSILON) * 100)
const rupees = (p: number) => p / 100

/**
 * Commission on each item, one fixed fee for the package, and GST on both.
 * Worked out in whole paise, so the parts always add up to `you_get`.
 */
export function workOutFees(items: { total: number; percent: number }[], fixedFee: number, gstPercent = FEE_GST_PERCENT) {
  const lines = items.map((i) => ({ total: paise(i.total), percent: i.percent, commission: Math.round((paise(i.total) * i.percent) / 100 + 1e-7) }))
  const sale = lines.reduce((a, l) => a + l.total, 0)
  const commission = lines.reduce((a, l) => a + l.commission, 0)
  const fixed = paise(fixedFee)
  const gst = Math.round(((commission + fixed) * gstPercent) / 100 + 1e-7)
  const fees = commission + fixed + gst
  return {
    sale_price: rupees(sale),
    line_commissions: lines.map((l) => rupees(l.commission)),
    commission: rupees(commission),
    fixed_fee: rupees(fixed),
    fee_gst_percent: gstPercent,
    fee_gst: rupees(gst),
    fees: rupees(fees),
    you_get: rupees(sale - fees),
  }
}

/** "You get" for one item sold on its own at this price, before TCS. */
export function feePreview(price: number, rate: FeeRate) {
  const { fees, you_get } = workOutFees([{ total: price, percent: rate.percent }], rate.fixed_fee)
  return { fees, you_get }
}

/** A function giving "you get" for a price and the product's categories, from the fees in force now. */
export async function feePreviewer(container: MedusaContainer) {
  const [table, parents] = await Promise.all([feeTableAt(container), categoryParents(container)])
  return (price: number, categoryIds: string[]) => feePreview(price, feeRate(table.rules, parents, categoryIds, price))
}

/** What one order item was sold at, frozen in order_terms.fee_lines. */
export type FeeLine = { line_item_id: string; percent: number }

type OrderItem = { id: string; total: number; quantity: number; category_ids: string[] }

/**
 * An order's fees for its terms. The price band goes by what the shopper paid
 * for one unit. A package has one fixed fee: the highest among its items.
 */
export function orderFeeTerms(rules: FeeRules, parents: CategoryParents, items: OrderItem[]) {
  const rates = items.map((i) => feeRate(rules, parents, i.category_ids, i.quantity > 0 ? rupees(paise(i.total / i.quantity)) : 0))
  const total = items.reduce((a, i) => a + i.total, 0)
  const average = total > 0 ? items.reduce((a, i, n) => a + i.total * rates[n].percent, 0) / total : (rates[0]?.percent ?? 0)
  return {
    commission_percent: Math.round(average),
    fixed_fee: rates.reduce((a, r) => Math.max(a, r.fixed_fee), 0),
    fee_lines: items.map((i, n): FeeLine => ({ line_item_id: i.id, percent: rates[n].percent })),
  }
}

export type FeeTerms = { commission_percent: number; fixed_fee: unknown; fee_gst_percent: number; fee_lines?: unknown }

type Sold = { total: number; tax_total: number; original_total?: number; original_tax_total?: number }

/**
 * A line as the seller sold it (#266): what the shopper paid plus the part of
 * a coupon we pay for, with the GST inside it at the line's own rate.
 */
export function withOurDiscount(line: Sold, ours: number): { total: number; tax_total: number } {
  if (!(ours > 0)) return { total: line.total, tax_total: line.tax_total }
  const total = rupees(paise(line.total) + paise(ours))
  const [base, tax] = line.original_total ? [line.original_total, line.original_tax_total ?? 0] : [line.total, line.tax_total]
  return { total, tax_total: base > 0 ? rupees(paise((total * tax) / base)) : 0 }
}

/** The fees of a placed order, from its own terms (never today's fee table) and each item's price with `withOurDiscount`. Orders from before #119 have one rate. */
export function feesFromTerms(items: { id: string; total: number }[], terms: FeeTerms) {
  const frozen = new Map(((terms.fee_lines ?? []) as FeeLine[]).map((l) => [l.line_item_id, l.percent]))
  const lines = items.map((i) => ({ total: i.total, percent: frozen.get(i.id) ?? Number(terms.commission_percent) }))
  const rates = new Set(lines.map((l) => l.percent))
  return {
    ...workOutFees(lines, Number(terms.fixed_fee), Number(terms.fee_gst_percent)),
    /** The one rate every item was sold at, or null when they differ. */
    commission_percent: rates.size === 1 ? lines[0].percent : null,
    line_percents: lines.map((l) => l.percent),
  }
}

type Taxed = { total: number; tax_total: number }

/**
 * What is left after TCS, by who ships. The delivery charge the shopper paid
 * pays for our courier; a seller who ships the order themselves keeps it
 * (decided 26 Dec 2026). It is on the seller's invoice either way, so TCS
 * covers it either way. No TCS without a GSTIN.
 */
export function payoutFor(youGet: number, items: Taxed[], delivery: Taxed[], opts: { has_gstin: boolean; can_self_ship: boolean }) {
  const sum = (rows: Taxed[], f: (r: Taxed) => number) => rows.reduce((a, r) => a + f(r), 0)
  const deliveryPaise = sum(delivery, (r) => paise(r.total))
  const taxable = sum([...items, ...delivery], (r) => paise(r.total) - paise(r.tax_total))
  const tcs = opts.has_gstin ? Math.round((taxable * TCS_PERCENT) / 100 + 1e-7) : 0
  const base = paise(youGet) - tcs
  return {
    delivery_charge: rupees(deliveryPaise),
    taxable_value: rupees(taxable),
    tcs_percent: opts.has_gstin ? TCS_PERCENT : 0,
    tcs: rupees(tcs),
    /** Per shipping method; self_ship is null where the seller can't ship it themselves. */
    net: { platform: rupees(base), self_ship: opts.can_self_ship ? rupees(base + deliveryPaise) : null },
  }
}
