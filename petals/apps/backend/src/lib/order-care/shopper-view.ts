import type { MedusaContainer } from "@medusajs/framework/types"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { CANCEL_REASON_LABEL, shopperCancelOption, type CancelOption } from "./cancel"
import { refundBreakdown, OPEN_RETURN, RETURN_LABEL, RETURN_RULES, shopperReturnView, type ReturnRow } from "./returns"

/*
 * What the shopper sees about cancellations and refunds on the orders list
 * and detail (#44), and the order group's status worked out from its
 * packages (lifecycles §1; nothing sets it directly).
 */

export type GroupStatus = "placed" | "in_progress" | "completed" | "cancelled" | "partially_cancelled"
export const GROUP_LABEL: Record<GroupStatus, string> = {
  placed: "Order placed",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
  partially_cancelled: "Some items cancelled",
}

/** Today as an IST calendar date. */
export const todayIst = (now = new Date()) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10)

const FINISHED = ["delivered", "returned"]

export function groupStatus(packages: { status: string; return_until: string | null }[], today = todayIst()): GroupStatus {
  if (!packages.length) return "placed"
  const cancelled = packages.filter((p) => p.status === "cancelled")
  if (cancelled.length === packages.length) return "cancelled"
  const done = packages.every((p) => p.status === "cancelled" || (FINISHED.includes(p.status) && (!p.return_until || p.return_until < today)))
  if (done) return "completed"
  if (cancelled.length) return "partially_cancelled"
  if (packages.some((p) => p.status !== "placed")) return "in_progress"
  return "placed"
}

export type RefundView = { status: "pending" | "processing" | "refunded" | "failed" | "pending_payout"; label: string; amount: number; method: "original" | "upi"; upi_last4: string | null }
export type CancelView = { option: CancelOption; status: "requested" | "cancelled" | "rejected" | null; reason: string | null; note: string | null; refund: RefundView | null; undelivered_refund: UndeliveredRefund | null }
/** The refund of a paid package that never arrived (#268). */
export type UndeliveredRefund = RefundView & { breakdown: ReturnType<typeof refundBreakdown> }

const REFUND_LABEL: Record<RefundView["status"], string> = {
  pending: "Refund on the way",
  processing: "Refund on the way",
  // A failed attempt is retried; the shopper is told it is still on its way, ops is alerted.
  failed: "Refund on the way",
  pending_payout: "Refund on the way",
  refunded: "Refunded",
}

export function refundView(r: { status: RefundView["status"]; amount: unknown; method: "original" | "upi"; upi_last4?: string | null; refunded_at?: unknown }): RefundView {
  return { status: r.status, label: REFUND_LABEL[r.status], amount: Number(r.amount), method: r.method, upi_last4: r.upi_last4 ?? null }
}

/** Cancellation and refund state per package (one query each, no N+1). */
export async function cancelViews(container: MedusaContainer, packages: { order_id: string; status: string }[]): Promise<Map<string, CancelView>> {
  const ids = packages.map((p) => p.order_id)
  const out = new Map<string, CancelView>()
  if (!ids.length) return out
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [cancellations, refunds] = await Promise.all([
    care.listPackageCancellations({ order_id: ids }, { select: ["order_id", "status", "reason", "decision_note", "created_at"], order: { created_at: "DESC" } }) as unknown as Promise<{ order_id: string; status: "requested" | "cancelled" | "rejected"; reason: string; decision_note: string | null }[]>,
    care.listPackageRefunds({ order_id: ids, kind: ["cancellation", "undelivered"] }, { select: ["order_id", "kind", "breakdown", "status", "amount", "method", "upi_last4"] }) as unknown as Promise<{ order_id: string; kind: string; breakdown: unknown; status: RefundView["status"]; amount: unknown; method: "original" | "upi"; upi_last4: string | null }[]>,
  ])
  for (const p of packages) {
    const latest = cancellations.find((c) => c.order_id === p.order_id)
    const refund = refunds.find((r) => r.order_id === p.order_id && r.kind === "cancellation")
    const undelivered = refunds.find((r) => r.order_id === p.order_id && r.kind === "undelivered")
    out.set(p.order_id, {
      option: shopperCancelOption(p.status, latest?.status === "requested"),
      status: latest?.status ?? null,
      reason: latest ? CANCEL_REASON_LABEL[latest.reason] ?? null : null,
      note: latest?.status === "rejected" ? latest.decision_note : null,
      refund: refund ? refundView(refund) : null,
      undelivered_refund: undelivered ? { ...refundView(undelivered), breakdown: refundBreakdown(undelivered.breakdown) } : null,
    })
  }
  return out
}

type PackageLike = { order_id: string; status: string; return_until: string | null }

type ReturnView = ReturnType<typeof shopperReturnView>

/** Each package's latest return (not counting cancelled ones once a newer exists) and whether a new one can start (#45). */
export async function returnViews(container: MedusaContainer, packages: PackageLike[], today = todayIst()) {
  const ids = packages.map((p) => p.order_id)
  const out = new Map<string, { return: ReturnView | null; return_option: { can_return: boolean; return_until: string | null } }>()
  if (!ids.length) return out
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [rows, refunds] = await Promise.all([
    care.listReturnRequests({ order_id: ids }, { relations: ["items"], order: { created_at: "DESC" } }) as unknown as Promise<ReturnRow[]>,
    care.listPackageRefunds({ order_id: ids, kind: "return" }, { select: ["source_id", "status", "amount", "method", "upi_last4", "refunded_at", "breakdown"] }) as unknown as Promise<{ source_id: string; status: string; amount: unknown; method: string; upi_last4: string | null; refunded_at: unknown; breakdown: unknown }[]>,
  ])
  for (const p of packages) {
    const mine = rows.filter((r) => r.order_id === p.order_id)
    const latest = mine[0]
    const open = mine.some((r) => OPEN_RETURN.includes(r.status))
    const done = mine.some((r) => r.status === "refunded")
    out.set(p.order_id, {
      return: latest ? shopperReturnView(latest, refunds.find((f) => f.source_id === latest.id) ?? null) : null,
      return_option: { can_return: p.status === "delivered" && !open && !done && !!p.return_until && p.return_until >= today, return_until: p.return_until },
    })
  }
  return out
}

const withReturn = <P extends PackageLike & { label?: string }>(p: P, r: { return: ReturnView | null; return_option: { can_return: boolean; return_until: string | null } } | undefined) => ({
  ...p,
  // The return's own step replaces Medusa's "Return requested" / "Returned" label (lifecycles §6).
  ...(r?.return && r.return.status !== "cancelled" ? { label: RETURN_LABEL[r.return.status] } : {}),
  return: r?.return ?? null,
  return_option: r?.return_option ?? { can_return: false, return_until: p.return_until },
})

/** Adds the group status and each package's cancel and return state to GET /store/v1/orders. */
export async function withCareList<T extends { orders: { packages: PackageLike[] }[] }>(container: MedusaContainer, page: T) {
  const all = page.orders.flatMap((o) => o.packages)
  const [views, returns] = await Promise.all([cancelViews(container, all), returnViews(container, all)])
  const today = todayIst()
  return {
    ...page,
    orders: page.orders.map((o) => {
      const status = groupStatus(o.packages, today)
      return { ...o, status, status_label: GROUP_LABEL[status], packages: o.packages.map((p) => withReturn({ ...p, cancel: views.get(p.order_id) ?? null }, returns.get(p.order_id))) }
    }),
  }
}

type DetailPackage = PackageLike & { items: { id: string; returnable: boolean }[] }

/** Adds the group status, each package's cancel and return state, and the hygiene rule on items, to GET /store/v1/orders/:id. */
export async function withCareDetail<T extends { packages: DetailPackage[] }>(container: MedusaContainer, order: T) {
  const [views, returns, hygiene] = await Promise.all([cancelViews(container, order.packages), returnViews(container, order.packages), hygieneItems(container, order.packages.map((p) => p.order_id))])
  const status = groupStatus(order.packages)
  return {
    ...order,
    status,
    status_label: GROUP_LABEL[status],
    packages: order.packages.map((p) =>
      withReturn({ ...p, cancel: views.get(p.order_id) ?? null, items: p.items.map((i) => (hygiene.has(i.id) ? { ...i, returnable: false, not_returnable_reason: "hygiene" as const } : { ...i, not_returnable_reason: i.returnable ? null : ("not_returnable" as const) })) }, returns.get(p.order_id))
    ),
  }
}

/** Line items that are skin or hair care (not returnable once delivered, #45). One query for every package. */
async function hygieneItems(container: MedusaContainer, orderIds: string[]) {
  if (!orderIds.length) return new Set<string>()
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "items.id", "items.product.categories.handle", "items.product.categories.parent_category.handle"], filters: { id: orderIds } })
  const out = new Set<string>()
  for (const o of data as Record<string, any>[]) {
    for (const i of (o.items ?? []) as Record<string, any>[]) {
      const handles = ((i?.product?.categories ?? []) as Record<string, any>[]).flatMap((c) => [c?.handle, c?.parent_category?.handle])
      if (handles.some((h) => RETURN_RULES.not_returnable_categories.includes(h))) out.add(i.id)
    }
  }
  return out
}
