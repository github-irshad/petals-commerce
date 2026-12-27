import { STARTING_MONEY_RULES } from "../../money-rules"
import { nextRun } from "../view"
import { settleOrder, type SettledReturn, type SettlementOrder } from "../settlement"

const order = (over: Partial<SettlementOrder> = {}): SettlementOrder => ({
  lines: [{ id: "a", quantity: 1, total: 1550, ours: 0, tax_percent: 5 }],
  delivery: { total: 50, ours: 0, tax_percent: 5 },
  terms: { commission_percent: 15, fixed_fee: 20, fee_gst_percent: 18, fee_lines: [{ line_item_id: "a", percent: 15 }, { line_item_id: "b", percent: 10 }] },
  rules: STARTING_MONEY_RULES,
  has_gstin: false,
  self_ship: false,
  ...over,
})
const kept = { kind: "delivered" as const, returns: [] }
const back = (over: Partial<SettledReturn> = {}): SettledReturn => ({ case: "return_changed_mind", items: [{ line_item_id: "a", quantity: 1, amount: 1550 }], whole: true, online: true, ...over })
const adds = (s: ReturnType<typeof settleOrder>) => expect(Math.round(Object.values(s.amounts).reduce((a, n) => a + n, 0) * 100)).toBe(Math.round(s.net * 100))

describe("settleOrder (#121)", () => {
  it("pays a kept order what the order page promised: PRD's ₹1,550 example", () => {
    const s = settleOrder(order(), kept)
    expect(s).toEqual({ net: 1252.05, amounts: { sale: 1550, commission: -232.5, fixed_fee: -20, gst_on_fees: -45.45 } })
  })

  it("takes TCS on goods and delivery, and leaves the delivery charge with a seller who shipped it", () => {
    const s = settleOrder(order({ has_gstin: true, self_ship: true }), kept)
    // 1600 / 1.05 × 0.5%
    expect(s.amounts).toMatchObject({ delivery: 50, tcs: -7.62 })
    expect(s.net).toBe(1294.43)
    adds(s)
  })

  it("counts our part of a coupon as sold", () => {
    expect(settleOrder(order({ lines: [{ id: "a", quantity: 1, total: 1395, ours: 155, tax_percent: 5 }] }), kept).net).toBe(1252.05)
  })

  it("leaves nothing for a change of mind: the shopper paid the couriers", () => {
    expect(settleOrder(order({ has_gstin: true }), { kind: "delivered", returns: [back()] })).toEqual({ net: -0.24, amounts: { sale: 1550, refund: -1550, tcs: -0.24 } })
    expect(settleOrder(order(), { kind: "delivered", returns: [back()] }).net).toBe(0)
  })

  it("keeps our fees and charges both couriers when the item was damaged or wrong", () => {
    const s = settleOrder(order(), { kind: "delivered", returns: [back({ case: "return_seller_fault" })] })
    expect(s.amounts).toEqual({ sale: 1550, refund: -1550, commission: -232.5, fixed_fee: -20, gst_on_fees: -45.45, delivery_cost: -50, return_courier: -80 })
    expect(s.net).toBe(-427.95)
  })

  it("gives back the commission on the part that came back, and keeps one fixed fee", () => {
    const lines = [{ id: "a", quantity: 2, total: 1000, ours: 0, tax_percent: 5 }, { id: "b", quantity: 1, total: 400, ours: 0, tax_percent: 5 }]
    const s = settleOrder(order({ lines }), { kind: "delivered", returns: [back({ case: "return_fit", whole: false, items: [{ line_item_id: "a", quantity: 1, amount: 500 }] })] })
    expect(s.amounts).toEqual({ sale: 1400, refund: -500, commission: -115, fixed_fee: -20, gst_on_fees: -24.3, return_courier: -80 })
    adds(s)
  })

  it("shares a refused cash on delivery parcel half and half, and charges nothing when the courier failed", () => {
    expect(settleOrder(order(), { kind: "undelivered", case: "refused_cod", online: false })).toEqual({ net: -65, amounts: { delivery_cost: -25, return_courier: -40 } })
    expect(settleOrder(order(), { kind: "undelivered", case: "courier_failed", online: true })).toEqual({ net: 0, amounts: {} })
  })

  it("gives a seller who shipped it themselves what the shopper paid for a refused parcel, but not for their own courier's failure", () => {
    const own = order({ self_ship: true })
    expect(settleOrder(own, { kind: "undelivered", case: "refused_prepaid", online: true }).amounts).toEqual({ delivery: 50, return_courier: 80 })
    expect(settleOrder(own, { kind: "undelivered", case: "courier_failed", online: true }).net).toBe(0)
  })

  it("charges a cancelled order only what the rules say", () => {
    expect(settleOrder(order(), { kind: "cancelled", case: "seller_cancelled" })).toEqual({ net: 0, amounts: {} })
    const rules = { ...STARTING_MONEY_RULES, cases: { ...STARTING_MONEY_RULES.cases, seller_cancelled: { keep_fees: false, seller_charge: 100 } } }
    expect(settleOrder(order({ rules }), { kind: "cancelled", case: "seller_cancelled" }).amounts).toEqual({ penalty: -100 })
  })
})

it("the next run is the first 2:30 AM in India at or after the moment", () => {
  expect(nextRun(new Date("2026-12-27T20:59:00Z"))).toBe("2026-12-28")
  expect(nextRun(new Date("2026-12-27T21:00:01Z"))).toBe("2026-12-29")
  expect(nextRun(new Date("2026-12-27T06:00:00Z"))).toBe("2026-12-28")
})
