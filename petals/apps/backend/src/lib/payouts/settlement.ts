import type { LedgerType } from "../../modules/payout/types"
import { feesFromTerms, TCS_PERCENT, withOurDiscount, type FeeTerms } from "../fees"
import type { CancelCaseId, MoneyRules, ShippedCaseId } from "../money-rules"
import { settleCase } from "../who-pays"

/*
 * What a seller gets for one order once its outcome is final (#121): the one
 * place the ledger's amounts are worked out, from the order's own terms and
 * the same `settleCase` figures the shopper's refund used. For an order that
 * is delivered and kept it equals "You get" on the order page (#120).
 */

const paise = (n: number) => Math.round((n + Number.EPSILON) * 100)
const rupees = (p: number) => p / 100

/** One item as sold. `total` is what the shopper paid for all its units; `ours` is our part of its coupon. */
export type SettledLine = { id: string; quantity: number; total: number; ours: number; tax_percent: number }
export type SettledReturn = {
  case: ShippedCaseId
  items: { line_item_id: string; quantity: number; /** What the shopper paid for them. */ amount: number }[]
  /** Everything in the package came back together. */
  whole: boolean
  online: boolean
}
export type SettlementOutcome = { kind: "delivered"; returns: SettledReturn[] } | { kind: "undelivered"; case: ShippedCaseId; online: boolean } | { kind: "cancelled"; case: CancelCaseId }

export type SettlementOrder = {
  lines: SettledLine[]
  /** `total` is what the shopper paid for delivery; `ours` is our part of a coupon on it. */
  delivery: { total: number; ours: number; tax_percent: number }
  terms: FeeTerms
  rules: MoneyRules
  has_gstin: boolean
  /** The seller used their own courier, so the delivery charge is theirs. */
  self_ship: boolean
}

export type Settlement = { net: number; amounts: Partial<Record<LedgerType, number>> }

export function settleOrder(order: SettlementOrder, outcome: SettlementOutcome): Settlement {
  const { rules, terms } = order
  const out: Partial<Record<LedgerType, number>> = {}
  const add = (type: LedgerType, p: number) => {
    if (p) out[type] = (out[type] ?? 0) + p
  }
  const sold = order.lines.map((l) => ({ ...l, paise: paise(withOurDiscount({ total: l.total, tax_total: 0 }, l.ours).total) }))
  const deliverySold = paise(order.delivery.total) + paise(order.delivery.ours)
  /** Fees on what counts as sold: line id → its value in paise. Nothing sold, no fees. */
  const fees = (values: Map<string, number>) => {
    if (!values.size) return
    const f = feesFromTerms([...values].map(([id, p]) => ({ id, total: rupees(p) })), terms)
    add("commission", -paise(f.commission))
    add("fixed_fee", -paise(f.fixed_fee))
    add("gst_on_fees", -paise(f.fee_gst))
  }
  const everything = () => new Map(sold.map((l) => [l.id, l.paise]))

  if (outcome.kind === "cancelled") {
    const rule = rules.cases[outcome.case]
    if (rule.keep_fees) fees(everything())
    add("penalty", -paise(rule.seller_charge))
  }

  if (outcome.kind === "undelivered") {
    const { seller, platform, refund } = settleCase(rules, outcome.case, { items: order.lines.reduce((a, l) => a + l.total, 0), delivery: order.delivery.total, online: outcome.online })
    if (seller.keep_fees) fees(everything())
    if (!order.self_ship) {
      add("delivery_cost", -paise(seller.forward))
      add("return_courier", -paise(seller.return_courier))
    } else if (outcome.case !== "courier_failed") {
      // They paid their own courier both ways, so they get what the shopper and we pay towards it. Their own courier failing is theirs.
      add("delivery", paise(order.delivery.total) - paise(refund.delivery) + paise(platform.forward))
      add("return_courier", paise(refund.return_courier) + paise(platform.return_courier))
    }
    add("gateway", -paise(seller.gateway))
    add("penalty", -paise(seller.charge))
  }

  if (outcome.kind === "delivered") {
    const units = new Map<string, number>()
    /** Units given back whose fees we gave back too. */
    const unfeed = new Map<string, number>()
    let deliveryBack = 0
    add("sale", sold.reduce((a, l) => a + l.paise, 0))
    if (order.self_ship) add("delivery", deliverySold)
    for (const r of outcome.returns) {
      const { seller, refund } = settleCase(rules, r.case, { items: r.items.reduce((a, i) => a + i.amount, 0), delivery: r.whole ? order.delivery.total : 0, online: r.online })
      for (const i of r.items) {
        units.set(i.line_item_id, (units.get(i.line_item_id) ?? 0) + i.quantity)
        if (!seller.keep_fees) unfeed.set(i.line_item_id, (unfeed.get(i.line_item_id) ?? 0) + i.quantity)
      }
      deliveryBack += paise(refund.delivery)
      add("delivery_cost", -paise(seller.forward))
      add("return_courier", -paise(seller.return_courier))
      add("gateway", -paise(seller.gateway))
      add("penalty", -paise(seller.charge))
    }
    const part = (l: (typeof sold)[number], n: number) => (n >= l.quantity ? l.paise : Math.round((l.paise * n) / l.quantity))
    const kept = sold.map((l) => ({ ...l, kept: l.paise - part(l, units.get(l.id) ?? 0) }))
    add("refund", kept.reduce((a, l) => a + l.kept - l.paise, 0))
    fees(new Map(sold.filter((l) => (unfeed.get(l.id) ?? 0) < l.quantity).map((l) => [l.id, l.paise - part(l, unfeed.get(l.id) ?? 0)])))
    if (order.has_gstin) {
      // On the seller's own invoice less credit notes: the items kept, and delivery unless it was refunded (CA to confirm, #126, #247).
      const base = (p: number, percent: number) => p - Math.round((p * percent) / (100 + percent))
      const taxable = kept.reduce((a, l) => a + base(l.kept, l.tax_percent), 0) + base(Math.max(0, deliverySold - deliveryBack), order.delivery.tax_percent)
      add("tcs", -Math.round((taxable * TCS_PERCENT) / 100 + 1e-7))
    }
  }

  const amounts = Object.fromEntries(Object.entries(out).filter(([, p]) => p).map(([k, p]) => [k, rupees(p)])) as Settlement["amounts"]
  return { net: rupees(Object.values(out).reduce((a, p) => a + p, 0)), amounts }
}
