import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import type { DiscountLine } from "../discounts"
import { orderMoneyRules } from "../money-rules"
import { OPEN_RETURN, type ReturnRow, type ReturnStatus } from "../order-care/returns"
import { undeliveredCase, UNDELIVERED_STATUSES } from "../order-care/undelivered"
import { groupNumber } from "../order-group/number"
import { packageState, STATUS_FIELDS } from "../shopper-orders"
import { returnCase, type RefundRecord } from "../who-pays"
import type { SettledReturn, SettlementOrder, SettlementOutcome } from "./settlement"

/*
 * Everything a settlement needs for a batch of orders (#121), in a fixed
 * number of queries however many orders there are.
 */

type Row = Record<string, any>

export type SettlementCase = {
  order_id: string
  seller_id: string
  number: string
  order_group_id: string
  placed_at: Date
  cod: boolean
  /** Lost or damaged on the way, so no courier brought it back. */
  lost: boolean
  order: SettlementOrder
  /** What happened; an order still on its way counts as delivered and kept. */
  outcome: SettlementOutcome
  /** When its amounts are due to the seller; null while that isn't known (on its way, or a return is open). */
  due_at: Date | null
}

/** Medusa takes returned units off a line's total once they are received. */
const RECEIVED: ReturnStatus[] = ["received", "accepted", "claim_raised", "refunded"]
const DAY_MS = 86_400_000

const rate = (row: Row) => ((row.tax_lines ?? []) as Row[]).filter(Boolean).reduce((a, t) => a + Number(t.rate ?? 0), 0)
const units = (l: Row) => Number(l.quantity)

export async function loadSettlements(container: MedusaContainer, orderIds: string[]): Promise<SettlementCase[]> {
  if (!orderIds.length) return []
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const filters = { order_id: orderIds }
  const [{ data: orders }, { data: terms }, { data: packings }, { data: shipments }, returns, refunds, cancellations] = await Promise.all([
    query.graph({
      entity: "order",
      fields: [
        ...STATUS_FIELDS,
        // Order totals asked for so Medusa works out each line's and method's totals.
        "item_total",
        "shipping_total",
        "items.id",
        "items.quantity",
        "items.total",
        "items.tax_lines.rate",
        "shipping_methods.total",
        "shipping_methods.tax_lines.rate",
        "seller.id",
        "seller.gstin_encrypted",
        "order_group.display_id",
      ],
      filters: { id: orderIds },
    }),
    query.graph({ entity: "order_terms", fields: ["*"], filters }),
    query.graph({ entity: "package_packing", fields: ["order_id", "method"], filters }),
    query.graph({ entity: "package_shipment", fields: ["order_id", "package_status", "ndr_reason", "rto_delivered_at", "lost_at"], filters }),
    care.listReturnRequests(filters, { relations: ["items"], take: 10_000 }) as unknown as Promise<ReturnRow[]>,
    care.listPackageRefunds({ ...filters, kind: "return" }, { select: ["source_id", "breakdown"], take: 10_000 }),
    care.listPackageCancellations({ ...filters, status: "cancelled" }, { select: ["order_id", "requested_by"], take: 10_000 }),
  ])
  const by = <T extends Row>(rows: T[]) => new Map(rows.map((r) => [r.order_id as string, r]))
  const [termsOf, packingOf, shipmentOf, cancelOf] = [by(terms as Row[]), by(packings as Row[]), by(shipments as Row[]), by(cancellations as Row[])]
  const refundOf = new Map(refunds.map((r) => [r.source_id, r.breakdown as unknown as RefundRecord | null]))

  return (orders as Row[]).flatMap((o): SettlementCase[] => {
    const t = termsOf.get(o.id)
    const sellerId = (t?.seller_id ?? o.seller?.id) as string | undefined
    if (!t || !sellerId) return []
    const state = packageState(o)
    const rules = orderMoneyRules(t)
    const mine = returns.filter((r) => r.order_id === o.id)
    const received = new Map<string, number>()
    for (const r of mine.filter((r) => RECEIVED.includes(r.status))) for (const i of r.items ?? []) received.set(i.line_item_id, (received.get(i.line_item_id) ?? 0) + Number(i.amount))
    const ours = new Map(((t.discount_lines ?? []) as DiscountLine[]).map((d) => [d.line_item_id, d.platform]))
    const lines = ((o.items ?? []) as Row[]).filter(Boolean).map((i) => ({ id: i.id as string, quantity: units(i), total: Number(i.total ?? 0) + (received.get(i.id) ?? 0), ours: ours.get(i.id) ?? 0, tax_percent: rate(i) }))
    const method = ((o.shipping_methods ?? []) as Row[]).filter(Boolean)[0]
    const online = !t.cod
    const outcome = ((): SettlementOutcome => {
      if (state.status === "cancelled") return { kind: "cancelled", case: ["seller", "system"].includes(cancelOf.get(o.id)?.requested_by) ? "seller_cancelled" : "shopper_cancelled" }
      const shipment = shipmentOf.get(o.id)
      if (shipment && UNDELIVERED_STATUSES.includes(shipment.package_status)) {
        const id = undeliveredCase(shipment.package_status, shipment.ndr_reason)
        return { kind: "undelivered", case: t.cod && id !== "courier_failed" ? "refused_cod" : id, online }
      }
      const done = mine.filter((r) => r.status === "refunded")
      return {
        kind: "delivered",
        returns: done.map((r): SettledReturn => ({
          case: refundOf.get(r.id)?.case ?? returnCase((r.items ?? []).map((i) => i.reason)),
          items: (r.items ?? []).map((i) => ({ line_item_id: i.line_item_id, quantity: Number(i.quantity), amount: Number(i.amount) })),
          whole: lines.every((l) => (r.items ?? []).some((i) => i.line_item_id === l.id && Number(i.quantity) >= l.quantity)),
          online: r.refund_method === "original",
        })),
      }
    })()
    const dueAt = (): Date | null => {
      if (outcome.kind === "cancelled") return new Date(state.canceled_at ?? 0)
      if (outcome.kind === "undelivered") return new Date(shipmentOf.get(o.id)?.rto_delivered_at ?? shipmentOf.get(o.id)?.lost_at ?? 0)
      if (!state.delivered_at || mine.some((r) => OPEN_RETURN.includes(r.status))) return null
      return new Date(new Date(state.delivered_at).getTime() + Math.max(rules.payouts.days_after_delivery, Number(t.return_window_days ?? 0)) * DAY_MS)
    }
    // The cash on delivery fee isn't a courier cost: on a refused package nobody paid it and nobody lost it.
    const feeNotPaid = outcome.kind === "undelivered" && t.cod ? Number(t.cod_fee ?? 0) : 0
    return [
      {
        order_id: o.id,
        seller_id: sellerId,
        number: o.order_group?.display_id ? groupNumber(o.order_group.display_id) : o.id,
        order_group_id: t.order_group_id,
        placed_at: new Date(t.placed_at),
        cod: !!t.cod,
        lost: shipmentOf.get(o.id)?.package_status === "lost_or_damaged",
        order: {
          lines,
          delivery: { total: Math.max(0, Math.round((Number(method?.total ?? 0) - feeNotPaid) * 100) / 100), ours: Number(t.platform_delivery_discount ?? 0), tax_percent: method ? rate(method) : 0 },
          terms: { commission_percent: Number(t.commission_percent), fixed_fee: t.fixed_fee, fee_gst_percent: Number(t.fee_gst_percent), fee_lines: t.fee_lines },
          rules,
          has_gstin: !!o.seller?.gstin_encrypted,
          self_ship: packingOf.get(o.id)?.method === "self_ship",
        },
        outcome,
        due_at: dueAt(),
      },
    ]
  })
}
