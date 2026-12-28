import { couponMoneyMetadata, minCartValue, readCouponMoney, splitDiscount } from "../discounts"
import { withOurDiscount } from "../fees"
import { MoneyRulesSchema, readMoneyRules, STARTING_MONEY_RULES } from "../money-rules"

const rules = STARTING_MONEY_RULES.discounts
const line = (total: number, original_total: number, adjustments: { amount: number; promotion_id: string }[]) => ({ total, original_total, adjustments })

describe("coupons we pay for (#266)", () => {
  it("splits a discount by who pays for each coupon, to the paisa", () => {
    const share = (id: string | null) => (id === "seller" ? 0 : id === "half" ? 50 : 100)
    expect(splitDiscount(line(900, 1000, [{ amount: 100, promotion_id: "ours" }]), share)).toEqual({ platform: 100, seller: 0 })
    expect(splitDiscount(line(900, 1000, [{ amount: 100, promotion_id: "seller" }]), share)).toEqual({ platform: 0, seller: 100 })
    expect(splitDiscount(line(850, 1000, [{ amount: 100, promotion_id: "ours" }, { amount: 50, promotion_id: "seller" }]), share)).toEqual({ platform: 100, seller: 50 })
    expect(splitDiscount(line(899.99, 1000, [{ amount: 100.01, promotion_id: "half" }]), share)).toEqual({ platform: 50.01, seller: 50 })
    expect(splitDiscount(line(1000, 1000, []), share)).toEqual({ platform: 0, seller: 0 })
  })

  it("puts our part back on the price with the GST it holds, a free item included", () => {
    expect(withOurDiscount({ total: 900, tax_total: 42.86, original_total: 1000, original_tax_total: 47.62 }, 100)).toEqual({ total: 1000, tax_total: 47.62 })
    expect(withOurDiscount({ total: 0, tax_total: 0, original_total: 1050, original_tax_total: 50 }, 1050)).toEqual({ total: 1050, tax_total: 50 })
    expect(withOurDiscount({ total: 900, tax_total: 42.86 }, 0)).toEqual({ total: 900, tax_total: 42.86 })
  })

  it("reads a coupon's own settings, and follows the rules when they are missing or broken", () => {
    const money = { platform_share_percent: 40, influencer: true, min_cart_value: 1500 }
    expect(readCouponMoney(couponMoneyMetadata({ other: 1 }, money))).toEqual(money)
    for (const bad of [null, {}, { sbm_money: { platform_share_percent: 400 } }]) expect(readCouponMoney(bad).platform_share_percent).toBeNull()
    expect(minCartValue(null, rules)).toBe(0)
    expect(minCartValue(couponMoneyMetadata(null, { ...money, min_cart_value: null }), rules)).toBe(999)
    expect(minCartValue(couponMoneyMetadata(null, money), rules)).toBe(1500)
  })

  it("checks the rules, and fills in parts added after a version was written", () => {
    expect(MoneyRulesSchema.safeParse(STARTING_MONEY_RULES).success).toBe(true)
    for (const bad of [{ max_percent: 101 }, { max_percent: 1.234 }, { platform_share_percent: -1 }, { extra: 1 }]) expect(MoneyRulesSchema.safeParse({ discounts: { ...rules, ...bad } }).success).toBe(false)
    expect(readMoneyRules({ discounts: { max_percent: 5 } }).discounts).toEqual({ ...rules, max_percent: 5 })
  })
})
