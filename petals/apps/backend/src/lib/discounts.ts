import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { refusalChargeOf } from "./order-care/refusals"
import { MAX_MIN_CART_VALUE, moneyRulesAt, type MoneyRules } from "./money-rules"

/*
 * Coupons and who pays for them (#266). Coupons are Medusa promotions; what
 * we add sits in the promotion's metadata. The part we pay for is our cost:
 * the seller's fees, TCS and payout are worked out as if the shopper had
 * paid it. The part a seller pays for lowers their sale price.
 */

type Row = Record<string, any>
type DiscountRules = MoneyRules["discounts"]

const twoDecimals = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6

/** What one coupon says about itself; null follows the money rules. */
export const CouponMoneySchema = z
  .object({
    /** Our share of the discount, 0 to 100. */
    platform_share_percent: z.number().min(0).max(100).refine(twoDecimals, "Use at most 2 decimals.").nullable(),
    influencer: z.boolean(),
    /** Items before the coupon, without delivery. */
    min_cart_value: z.number().min(0).max(MAX_MIN_CART_VALUE).refine(twoDecimals, "Use at most 2 decimals.").nullable(),
  })
  .strict()
export type CouponMoney = z.infer<typeof CouponMoneySchema>

const KEY = "sbm_money"
const FOLLOWS_RULES: CouponMoney = { platform_share_percent: null, influencer: false, min_cart_value: null }

export function readCouponMoney(metadata: unknown): CouponMoney {
  const parsed = CouponMoneySchema.safeParse((metadata as Row | null)?.[KEY])
  return parsed.success ? parsed.data : FOLLOWS_RULES
}
export const couponMoneyMetadata = (metadata: unknown, money: CouponMoney) => ({ ...((metadata as Row | null) ?? {}), [KEY]: money })

const shareOf = (metadata: unknown, rules: DiscountRules) => readCouponMoney(metadata).platform_share_percent ?? rules.platform_share_percent

export function minCartValue(metadata: unknown, rules: DiscountRules) {
  const m = readCouponMoney(metadata)
  return m.min_cart_value ?? (m.influencer ? rules.influencer_min_cart_value : 0)
}

const paise = (n: number) => Math.round((n + Number.EPSILON) * 100)
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`

/** Who paid how much of one item's (or the delivery's) discount. */
export type DiscountLine = { line_item_id: string; platform: number; seller: number }

type Discounted = { total: unknown; original_total: unknown; adjustments?: (Row | null)[] | null }

/**
 * One line's discount (what the shopper saved, tax included), split between
 * us and the seller by the coupons on it. Two whole-paise parts that add up.
 */
export function splitDiscount(line: Discounted, shareOfPromotion: (promotionId: string | null) => number) {
  const saved = Math.max(0, paise(Number(line.original_total ?? 0)) - paise(Number(line.total ?? 0)))
  const adjustments = (line.adjustments ?? []).filter((a): a is Row => !!a && Number(a.amount) > 0)
  const sum = adjustments.reduce((a, x) => a + Number(x.amount), 0)
  if (!saved || !sum) return { platform: 0, seller: 0 }
  const ours = adjustments.reduce((a, x) => a + (Number(x.amount) * shareOfPromotion(x.promotion_id ?? null)) / 100, 0)
  const platform = Math.round((saved * ours) / sum)
  return { platform: platform / 100, seller: (saved - platform) / 100 }
}

/** Each promotion's share we pay, by id. One that is gone follows the rules. */
export async function promotionShares(container: MedusaContainer, promotionIds: string[], rules: DiscountRules) {
  const ids = [...new Set(promotionIds)]
  const { data } = ids.length
    ? await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "promotion", fields: ["id", "metadata"], filters: { id: ids } })
    : { data: [] }
  const shares = new Map((data as Row[]).map((p) => [p.id as string, shareOf(p.metadata, rules)]))
  return (id: string | null) => (id ? shares.get(id) : undefined) ?? rules.platform_share_percent
}

const PROMOTION_FIELDS = ["id", "code", "is_automatic", "metadata", "application_method.type", "application_method.target_type", "application_method.value", "application_method.allocation", "application_method.max_quantity"]

/** Our part of a percentage coupon, as a percent of the items it covers; null when only a cart can tell. */
function percentWePay(p: Row, rules: DiscountRules) {
  const m = p.application_method
  if (m?.type !== "percentage" || m.target_type === "shipping_methods") return null
  return (Number(m.value) * shareOf(p.metadata, rules)) / 100
}

const overLimit = (rules: DiscountRules) => `The most we pay for coupons is ${rules.max_percent}% of the item value. Lower the discount, let the seller pay part of it, or raise the limit in Money rules.`

/** Admin: refuses a percentage coupon that would cost us more than the limit. A fixed amount depends on the cart, so it is checked there. */
export async function checkCouponsWithinLimit(container: MedusaContainer, promotionIds: string[]) {
  if (!promotionIds.length) return
  const [{ rules }, { data }] = await Promise.all([
    moneyRulesAt(container),
    container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "promotion", fields: PROMOTION_FIELDS, filters: { id: promotionIds } }),
  ])
  for (const p of data as Row[]) {
    const ours = percentWePay(p, rules.discounts)
    if (ours !== null && ours > rules.discounts.max_percent + 1e-6) throw new MedusaError(MedusaError.Types.INVALID_DATA, overLimit(rules.discounts))
  }
}

async function loadCart(container: MedusaContainer, cartId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    // Item totals asked for so Medusa works out each line's total.
    fields: ["id", "item_total", "original_item_total", "items.id", "items.quantity", "items.total", "items.original_total", "items.metadata", "items.adjustments.amount", "items.adjustments.promotion_id", "promotions.id", "promotions.code"],
    filters: { id: cartId },
  })
  const items = (((data[0] as Row | undefined)?.items ?? []) as Row[]).filter((i) => i && !refusalChargeOf(i))
  const promotions = (((data[0] as Row | undefined)?.promotions ?? []) as (Row | null)[]).filter((p): p is Row => !!p)
  const codes = promotions.map((p) => p.code as string | undefined).filter((c): c is string => !!c)
  return { items, codes, promotion_ids: promotions.map((p) => p.id as string), value: items.reduce((a, i) => a + Number(i.original_total ?? 0), 0) }
}

const tooSmall = (code: string, min: number) => `Coupon ${code} needs a bag of at least ${inr(min)}, not counting delivery.`
const tooBig = (codes: string[]) => (codes.length === 1 ? `Coupon ${codes[0]} is above the discount limit for this bag, so it can't be used.` : "Together these coupons are above the discount limit for this bag. Remove one of them.")

/**
 * Before codes go on a cart: big enough for each code, and all of them
 * together within what we pay for. Medusa also sends the codes already on
 * the cart through here whenever the bag changes; those pass, so a shopper
 * can always take items out (the payment step checks again).
 */
export async function checkCouponsForCart(container: MedusaContainer, cartId: string, sent: string[], keepOthers: boolean) {
  if (!sent.length) return
  const cart = await loadCart(container, cartId)
  if (sent.every((c) => cart.codes.includes(c))) return
  const codes = [...new Set([...(keepOthers ? cart.codes : []), ...sent])]
  const [{ rules }, { data }] = await Promise.all([
    moneyRulesAt(container),
    container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "promotion", fields: PROMOTION_FIELDS, filters: { code: codes } }),
  ])
  const promotions = data as Row[]
  // An empty bag has nothing to discount yet; the payment step checks again.
  if (!cart.value) return
  for (const p of promotions) {
    const min = minCartValue(p.metadata, rules.discounts)
    if (cart.value < min) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, tooSmall(p.code, min))
  }
  const units = cart.items.reduce((a, i) => a + Number(i.quantity), 0)
  const cost = (p: Row) => {
    const byPercent = percentWePay(p, rules.discounts)
    if (byPercent !== null) return byPercent
    const m = p.application_method
    if (m?.type !== "fixed" || m.target_type === "shipping_methods") return 0
    const times = m.allocation === "each" ? Math.min(units, Number(m.max_quantity ?? units)) : 1
    const amount = Math.min(cart.value, Number(m.value) * times)
    return (amount / cart.value) * shareOf(p.metadata, rules.discounts)
  }
  const paidByUs = promotions.map((p) => ({ code: p.code as string, percent: cost(p) })).filter((p) => p.percent > 0)
  if (paidByUs.reduce((a, p) => a + p.percent, 0) > rules.discounts.max_percent + 0.01) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, tooBig(paidByUs.map((p) => p.code)))
}

/**
 * Before paying: the bag may have changed since the code went on, and so may
 * the rules. Checked here and not when the order is placed, because by then
 * the shopper has paid. Null when all is well, else what to tell them.
 */
export async function couponProblem(container: MedusaContainer, cartId: string): Promise<string | null> {
  const { rules } = await moneyRulesAt(container)
  const cart = await loadCart(container, cartId)
  // The bag's own list too: a code that only takes money off delivery is on no item.
  const ids = [...new Set([...cart.promotion_ids, ...cart.items.flatMap((i) => ((i.adjustments ?? []) as (Row | null)[]).map((a) => a?.promotion_id))].filter((id): id is string => !!id))]
  if (!ids.length) return null
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "promotion", fields: PROMOTION_FIELDS, filters: { id: ids } })
  // The shopper can take off a code, not an automatic promotion.
  const codes = (data as Row[]).filter((p) => !p.is_automatic)
  if (!codes.length) return null
  for (const p of codes) {
    const min = minCartValue(p.metadata, rules.discounts)
    if (cart.value < min) return `${tooSmall(p.code, min)} Add more or remove the coupon.`
  }
  const shares = new Map((data as Row[]).map((p) => [p.id as string, shareOf(p.metadata, rules.discounts)]))
  const ours = cart.items.reduce((a, i) => a + splitDiscount(i as Discounted, (id) => (id ? shares.get(id) : undefined) ?? rules.discounts.platform_share_percent).platform, 0)
  // A paisa of rounding per line is fine.
  if (ours > (cart.value * rules.discounts.max_percent) / 100 + 0.01 * cart.items.length + 1e-6) return tooBig(codes.map((p) => p.code))
  return null
}
