import type { LedgerType } from "../../modules/payout/types"
import type { SettlementCase } from "../payouts/load"
import { settleOrder } from "../payouts/settlement"
import { settleCase } from "../who-pays"

/*
 * What one order earned or cost us (#203). The seller's side is `settleOrder`,
 * the same figures that go on the ledger, so the two can't disagree: the lines
 * add up to what the shopper paid and kept paying, minus the seller's payout,
 * the GST and TCS we pass to the government, and our own costs.
 *
 * Couriers, the payment charge and packaging are the costs in the order's own
 * money rules until providers report the real ones (#87). The influencer's
 * pay joins with Phase 2 (#74).
 */

const paise = (n: number) => Math.round((n + Number.EPSILON) * 100)

/** Positive is money for us, negative a cost. */
export const PROFIT_LINES = ["commission", "fixed_fee", "delivery", "from_shopper", "from_seller", "coupons", "gateway", "courier_out", "courier_back", "packaging", "recovered", "adjustments"] as const
export type ProfitLine = (typeof PROFIT_LINES)[number]
export type OrderProfit = {
  lines: Record<ProfitLine, number>
  /** The lines added up. */
  profit: number
  /** The flat estimate of costs nobody bills per order, as a positive number. */
  running: number
  /** Profit less running costs. */
  net: number
}

/** `adjustments` is what was added to the seller's balance for this order; `recovered` what the shopper later paid for refusing it (#271). */
export function orderProfit(c: Pick<SettlementCase, "order" | "outcome" | "cod" | "lost">, adjustments = 0, recovered = 0): OrderProfit {
  const { order, outcome } = c
  const { costs } = order.rules
  const ledger = settleOrder(order, outcome).amounts
  const seller = (...types: LedgerType[]) => types.reduce((a, t) => a + paise(ledger[t] ?? 0), 0)
  const itemsPaid = order.lines.reduce((a, l) => a + paise(l.total), 0)
  const deliveryPaid = paise(order.delivery.total)

  let itemsKept = 0
  let deliveryKept = 0
  let fromShopper = 0
  let parcelsBack = 0
  const refunded = (r: ReturnType<typeof settleCase>["refund"]) => {
    deliveryKept -= paise(r.delivery)
    fromShopper += paise(r.return_courier) + paise(r.gateway)
  }
  if (outcome.kind === "delivered") {
    itemsKept = itemsPaid
    deliveryKept = deliveryPaid
    for (const r of outcome.returns) {
      const items = r.items.reduce((a, i) => a + i.amount, 0)
      itemsKept -= paise(items)
      parcelsBack++
      refunded(settleCase(order.rules, r.case, { items, delivery: r.whole ? order.delivery.total : 0, online: r.online }).refund)
    }
  }
  // Cash on delivery that never arrived: nothing was paid, so nothing was kept.
  if (outcome.kind === "undelivered" && !c.cod) {
    deliveryKept = deliveryPaid
    refunded(settleCase(order.rules, outcome.case, { items: itemsPaid / 100, delivery: order.delivery.total, online: outcome.online }).refund)
  }

  const delivered = outcome.kind === "delivered"
  const shipped = outcome.kind !== "cancelled"
  const couponItems = delivered ? seller("sale", "refund") - itemsKept : 0
  const couponDelivery = delivered ? paise(order.delivery.ours) : 0
  const ownCourier = shipped && !order.self_ship
  // A seller who ships it pays their own courier out and for a parcel that never arrived; we collect returns from the shopper.
  if (outcome.kind === "undelivered" && ownCourier && !c.lost) parcelsBack++

  const p: Record<ProfitLine, number> = {
    commission: -seller("commission"),
    fixed_fee: -seller("fixed_fee"),
    delivery: deliveryKept + couponDelivery - seller("delivery"),
    from_shopper: fromShopper,
    from_seller: -seller("delivery_cost", "return_courier", "gateway", "penalty"),
    coupons: -couponItems - couponDelivery,
    gateway: c.cod ? 0 : -Math.round(((itemsPaid + deliveryPaid) * costs.gateway_percent) / 100),
    courier_out: ownCourier ? -paise(costs.courier_out) : 0,
    courier_back: -parcelsBack * paise(costs.return_courier),
    packaging: shipped ? -paise(costs.packaging) : 0,
    recovered: paise(recovered),
    adjustments: -paise(adjustments),
  }
  const profit = Object.values(p).reduce((a, n) => a + n, 0)
  const running = paise(costs.running)
  // `|| 0` so a line without an amount is 0, never -0.
  return { lines: Object.fromEntries(PROFIT_LINES.map((k) => [k, p[k] / 100 || 0])) as OrderProfit["lines"], profit: profit / 100 || 0, running: running / 100, net: (profit - running) / 100 || 0 }
}

/** Several orders together, to the paisa. */
export function addProfits(rows: OrderProfit[]): OrderProfit {
  const sum = (f: (r: OrderProfit) => number) => rows.reduce((a, r) => a + paise(f(r)), 0) / 100
  return { lines: Object.fromEntries(PROFIT_LINES.map((k) => [k, sum((r) => r.lines[k])])) as OrderProfit["lines"], profit: sum((r) => r.profit), running: sum((r) => r.running), net: sum((r) => r.net) }
}
