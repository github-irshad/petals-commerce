import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { groupNumber } from "../order-group/number"
import { addDays, packageState, type PackageStatus } from "../shopper-orders"
import { SHIPMENT_STATUS_FIELDS } from "../shipping/shopper-view"
import { OPEN_RETURN, type ReturnStatus } from "./returns"
import { todayIst } from "./shopper-view"
import { undeliveredCase } from "./undelivered"

/*
 * A shopper's cash on delivery orders that aren't finished (one at a time,
 * Irshad 27 Dec 2026). A checkout counts once, however many sellers it has.
 * A package is finished when it was cancelled before it shipped, delivered
 * with its return period over and no return under way, or when the courier
 * failed. One the shopper refused or couldn't be reached for isn't: that
 * order didn't succeed. Paying a refused one's courier cost (#271), or our
 * team waiving it, finishes it.
 */

type Row = Record<string, any>

export function codPackageFinished(p: { status: PackageStatus; ndr_reason: string | null; return_until: string | null; returns: ReturnStatus[]; refusal_settled?: boolean }, today: string) {
  if (p.refusal_settled) return true
  if (p.status === "cancelled" || p.status === "lost_or_damaged") return true
  if (p.status === "rto_delivered") return undeliveredCase(p.status, p.ndr_reason) === "courier_failed"
  if (p.returns.some((s) => OPEN_RETURN.includes(s))) return false
  if (p.returns.includes("refunded")) return true
  return ["delivered", "return_requested", "returned"].includes(p.status) && (!p.return_until || p.return_until < today)
}

/** The numbers (SBM-1001) of the shopper's unfinished cash on delivery orders, newest first; null for one placed moments ago that has no number yet. */
export async function openCodOrders(container: MedusaContainer, customerId: string, now = new Date()): Promise<(string | null)[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [mine, { data: recent }] = await Promise.all([
    groups.listOrderGroups({ customer_id: customerId }, { select: ["id", "display_id", "checkout_order_id"], relations: ["allocations"], order: { display_id: "DESC" }, take: 500 }),
    // Placed, but not split into packages yet (a retry can take 10 minutes or more).
    query.graph({ entity: "order", fields: ["id", "canceled_at", "payment_collections.payments.provider_id"], filters: { customer_id: customerId, created_at: { $gte: new Date(now.getTime() - 86_400_000) } } as never }),
  ])
  const allTerms = mine.length ? await groups.listOrderTerms({ order_group_id: mine.map((g) => g.id) }, { select: ["order_id", "order_group_id", "return_window_days", "cod"] }) : []
  // An order's terms are written last: until then its group doesn't say it is cash on delivery.
  const withTerms = new Set(allTerms.map((t) => t.order_group_id))
  const grouped = new Set(mine.filter((g) => withTerms.has(g.id)).flatMap((g) => [g.checkout_order_id, ...g.allocations.map((a) => a.order_id)]))
  const unsplit = (recent as Row[]).filter((o) => !grouped.has(o.id) && !o.canceled_at && ((o.payment_collections ?? []) as Row[]).some((c) => ((c?.payments ?? []) as Row[]).some((p) => /cod/i.test(String(p?.provider_id ?? "")))))
  const open: (string | null)[] = unsplit.map(() => null)
  const terms = allTerms.filter((t) => t.cod)
  if (!terms.length) return open
  const ids = terms.map((t) => t.order_id)
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [{ data: orders }, returns, settled] = await Promise.all([
    query.graph({
      entity: "order",
      fields: ["id", "status", "canceled_at", "fulfillments.packed_at", "fulfillments.shipped_at", "fulfillments.delivered_at", "fulfillments.canceled_at", "returns.status", "package_shipment.ndr_reason", ...SHIPMENT_STATUS_FIELDS],
      filters: { id: ids },
    }),
    care.listReturnRequests({ order_id: ids }, { select: ["order_id", "status"] }),
    care.listRefusalCharges({ order_id: ids, status: ["paid", "waived"] }, { select: ["order_id"] }),
  ])
  const refusalSettled = new Set(settled.map((r) => r.order_id))
  const today = todayIst(now)
  const orderOf = new Map((orders as Row[]).map((o) => [o.id as string, o]))
  const openGroups = new Set(
    terms
      .filter((t) => {
        const o = orderOf.get(t.order_id)
        if (!o) return false
        const s = packageState(o)
        const days = Number(t.return_window_days ?? 0)
        return !codPackageFinished(
          {
            status: s.status,
            ndr_reason: (o.package_shipment?.ndr_reason as string | null) ?? null,
            return_until: s.delivered_at && days > 0 ? addDays(s.delivered_at, days) : null,
            returns: returns.filter((r) => r.order_id === t.order_id).map((r) => r.status as ReturnStatus),
            refusal_settled: refusalSettled.has(t.order_id),
          },
          today
        )
      })
      .map((t) => t.order_group_id)
  )
  return [...open, ...mine.filter((g) => openGroups.has(g.id)).map((g) => groupNumber(g.display_id))]
}
