import { STARTING_MONEY_RULES } from "../../money-rules"
import { settleOrder, type SettledReturn, type SettlementOrder, type SettlementOutcome } from "../../payouts/settlement"
import { settleCase } from "../../who-pays"
import { addProfits, orderProfit } from "../profit"

const order = (over: Partial<SettlementOrder> = {}): SettlementOrder => ({
  lines: [{ id: "a", quantity: 1, total: 1550, ours: 0, tax_percent: 5 }],
  delivery: { total: 50, ours: 0, tax_percent: 5 },
  terms: { commission_percent: 15, fixed_fee: 20, fee_gst_percent: 18, fee_lines: [{ line_item_id: "a", percent: 15 }] },
  rules: STARTING_MONEY_RULES,
  has_gstin: true,
  self_ship: false,
  ...over,
})
const kept: SettlementOutcome = { kind: "delivered", returns: [] }
const back = (over: Partial<SettledReturn> = {}): SettlementOutcome => ({ kind: "delivered", returns: [{ case: "return_changed_mind", items: [{ line_item_id: "a", quantity: 1, amount: 1550 }], whole: true, online: true, ...over }] })
const profit = (o: SettlementOrder, outcome: SettlementOutcome, cod = false, lost = false) => orderProfit({ order: o, outcome, cod, lost })

/** The same result from the money itself: what the shopper paid less refunds, the seller, the government and our bills. */
function cash(o: SettlementOrder, outcome: SettlementOutcome, cod: boolean, lost: boolean) {
  const { costs } = o.rules
  const items = o.lines.reduce((a, l) => a + l.total, 0)
  let money = cod && outcome.kind !== "delivered" ? 0 : items + o.delivery.total
  let couriers = outcome.kind === "cancelled" ? 0 : costs.packaging + (o.self_ship ? 0 : costs.courier_out)
  if (outcome.kind === "cancelled" && !cod) money = 0
  if (outcome.kind === "undelivered") {
    if (!cod) money -= settleCase(o.rules, outcome.case, { items, delivery: o.delivery.total, online: outcome.online }).refund.amount
    if (!o.self_ship && !lost) couriers += costs.return_courier
  }
  if (outcome.kind === "delivered") {
    for (const r of outcome.returns) {
      money -= settleCase(o.rules, r.case, { items: r.items.reduce((a, i) => a + i.amount, 0), delivery: r.whole ? o.delivery.total : 0, online: r.online }).refund.amount
      couriers += costs.return_courier
    }
  }
  const s = settleOrder(o, outcome)
  const gateway = cod ? 0 : Math.round((items + o.delivery.total) * costs.gateway_percent) / 100
  return money - s.net + (s.amounts.gst_on_fees ?? 0) + (s.amounts.tcs ?? 0) - gateway - couriers
}

describe("orderProfit (#203)", () => {
  it("adds up a kept order: fees and delivery, less the payment charge and the courier", () => {
    const r = profit(order(), kept)
    expect(r.lines).toMatchObject({ commission: 232.5, fixed_fee: 20, delivery: 50, coupons: 0, gateway: -37.76, courier_out: -75, courier_back: 0 })
    expect(r).toMatchObject({ profit: 189.74, running: 40, net: 149.74 })
  })

  it("takes the coupon we pay for off our side", () => {
    const r = profit(order({ lines: [{ id: "a", quantity: 1, total: 1395, ours: 155, tax_percent: 5 }] }), kept)
    expect(r.lines).toMatchObject({ commission: 232.5, coupons: -155 })
    expect(r.net).toBe(-1.6)
  })

  it("shows what a refused cash on delivery parcel costs us after the seller's half", () => {
    expect(profit(order(), { kind: "undelivered", case: "refused_cod", online: false }, true)).toMatchObject({ lines: { from_seller: 65, courier_out: -75, courier_back: -80, delivery: 0 }, profit: -90 })
  })

  it("always equals the money in less the money out", () => {
    const shares = { shopper: 30, seller: 20 }
    const mixed = { ...STARTING_MONEY_RULES, costs: { ...STARTING_MONEY_RULES.costs, packaging: 12 }, cases: Object.fromEntries(Object.keys(STARTING_MONEY_RULES.cases).map((k) => [k, k.endsWith("cancelled") ? { keep_fees: true, seller_charge: 50 } : { keep_fees: true, seller_charge: 25, forward: shares, return: shares, gateway: shares }])) as typeof STARTING_MONEY_RULES.cases }
    const outcomes: SettlementOutcome[] = [
      kept,
      back(),
      back({ case: "return_seller_fault" }),
      back({ case: "return_fit", online: false }),
      ...(["refused_prepaid", "not_reached_prepaid", "refused_cod", "courier_failed"] as const).map((id) => ({ kind: "undelivered" as const, case: id, online: id !== "refused_cod" })),
      { kind: "cancelled", case: "seller_cancelled" },
      { kind: "cancelled", case: "shopper_cancelled" },
    ]
    let checked = 0
    for (const rules of [STARTING_MONEY_RULES, mixed])
      for (const self_ship of [false, true])
        for (const ours of [0, 155])
          for (const lost of [false, true])
            for (const outcome of outcomes) {
              const o = order({ rules, self_ship, lines: [{ id: "a", quantity: 1, total: 1550, ours, tax_percent: 5 }], delivery: { total: 50, ours: ours ? 10 : 0, tax_percent: 5 } })
              const cod = (outcome.kind === "undelivered" && !outcome.online) || (outcome.kind === "delivered" && outcome.returns.some((r) => !r.online))
              expect([JSON.stringify({ outcome, self_ship, ours, lost }), profit(o, outcome, cod, lost).profit]).toEqual([JSON.stringify({ outcome, self_ship, ours, lost }), Math.round(cash(o, outcome, cod, lost) * 100) / 100 || 0])
              checked++
            }
    expect(checked).toBe(160)
  })

  it("adds orders up to the paisa", () => {
    const r = profit(order(), kept)
    expect(addProfits([r, r, r])).toMatchObject({ profit: 569.22, running: 120, net: 449.22, lines: { commission: 697.5 } })
  })
})
