import { MoneyRulesSchema, orderMoneyRules, readMoneyRules, STARTING_MONEY_RULES as RULES, type MoneyRules, type ShippedCaseId } from "../money-rules"
import { returnCase, settleCase, shopperTerms } from "../who-pays"

const paid = { items: 1000, delivery: 75, online: true }
const settle = (id: ShippedCaseId, input = paid, rules: MoneyRules = RULES) => settleCase(rules, id, input)

// Every row of docs/lifecycles.md §4.1, on a ₹1,000 item with ₹75 delivery.
describe("who pays (#267)", () => {
  it.each<[ShippedCaseId, number, object, object]>([
    ["return_changed_mind", 894.63, { keep_fees: false, forward: 0, return_courier: 0, gateway: 0 }, { forward: 0, return_courier: 0, gateway: 0 }],
    ["refused_prepaid", 894.63, { keep_fees: false, forward: 0, return_courier: 0, gateway: 0 }, { forward: 0, return_courier: 0, gateway: 0 }],
    ["not_reached_prepaid", 1000, { keep_fees: false, forward: 0, return_courier: 0, gateway: 0 }, { forward: 0, return_courier: 80, gateway: 25.37 }],
    ["courier_failed", 1075, { keep_fees: false, forward: 0, return_courier: 0, gateway: 0 }, { forward: 75, return_courier: 80, gateway: 25.37 }],
    ["return_fit", 1000, { keep_fees: false, forward: 0, return_courier: 80, gateway: 0 }, { forward: 0, return_courier: 0, gateway: 25.37 }],
    ["return_seller_fault", 1075, { keep_fees: true, forward: 75, return_courier: 80, gateway: 0 }, { forward: 0, return_courier: 0, gateway: 25.37 }],
  ])("%s: the shopper gets ₹%s back", (id, amount, seller, platform) => {
    const out = settle(id)
    expect(out.refund.amount).toBe(amount)
    expect(out.seller).toMatchObject(seller)
    expect(out.platform).toEqual(platform)
  })

  it("shares a refused cash on delivery parcel equally, and takes no payment charge", () => {
    const out = settle("refused_cod", { items: 1000, delivery: 75, online: false })
    expect(out.seller).toMatchObject({ forward: 37.5, return_courier: 40, gateway: 0 })
    expect(out.platform).toEqual({ forward: 37.5, return_courier: 40, gateway: 0 })
  })

  it("never takes more than the refund, and loses no paisa when a cost is split", () => {
    expect(settle("return_changed_mind", { items: 50, delivery: 0, online: true })).toMatchObject({ refund: { return_courier: 50, gateway: 0, amount: 0 }, platform: { return_courier: 30, gateway: 1.18 } })
    const thirds = structuredClone(RULES)
    thirds.cases.return_fit.return = { shopper: 33.33, seller: 33.33 }
    thirds.costs.return_courier = 0.05
    const { refund, seller, platform } = settle("return_fit", paid, thirds)
    expect(Math.round((refund.return_courier + seller.return_courier + platform.return_courier) * 100)).toBe(5)
  })

  it("takes the reason kindest to the shopper when items come back for different reasons", () => {
    expect(returnCase(["changed_mind"])).toBe("return_changed_mind")
    expect(returnCase(["changed_mind", "too_small"])).toBe("return_fit")
    expect(returnCase(["changed_mind", "too_small", "damaged"])).toBe("return_seller_fault")
    expect(returnCase(["something_new"])).toBe("return_seller_fault")
  })

  it("tells the shopper what comes off, in plain words", () => {
    expect(shopperTerms(RULES, "return_changed_mind", { online: true })).toBe("We take ₹80 for the courier back and the payment charge (2.36% of what you paid) off your refund. The delivery charge isn't refunded.")
    expect(shopperTerms(RULES, "return_changed_mind", { online: false })).toBe("We take ₹80 for the courier back off your refund. The delivery charge isn't refunded.")
    expect(shopperTerms(RULES, "return_seller_fault", { online: true })).toBe("Nothing is taken off what you paid for the items. The delivery charge is refunded too when the whole package comes back.")
  })

  it("refuses shares above 100%, and takes nothing off orders from before the rules", () => {
    expect(MoneyRulesSchema.safeParse(RULES).success).toBe(true)
    const over = structuredClone(RULES)
    over.cases.refused_cod.forward = { shopper: 60, seller: 50 }
    expect(MoneyRulesSchema.safeParse(over).success).toBe(false)
    expect(settleCase(orderMoneyRules({ money_rules: null }), "return_changed_mind", paid).refund.amount).toBe(1000)
    expect(settleCase(orderMoneyRules({ money_rules: null }), "refused_prepaid", paid).refund.amount).toBe(1075)
    expect(readMoneyRules({ costs: { return_courier: 60 } }).costs).toEqual({ return_courier: 60, gateway_percent: 2.36 })
  })
})
