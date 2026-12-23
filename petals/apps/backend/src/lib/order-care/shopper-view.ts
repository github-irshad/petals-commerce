import type { MedusaContainer } from "@medusajs/framework/types"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { CANCEL_REASON_LABEL, shopperCancelOption, type CancelOption } from "./cancel"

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

const FINISHED = ["delivered", "returned", "refunded", "return_closed"]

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
export type CancelView = { option: CancelOption; status: "requested" | "cancelled" | "rejected" | null; reason: string | null; note: string | null; refund: RefundView | null }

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
    care.listPackageRefunds({ order_id: ids, kind: "cancellation" }, { select: ["order_id", "status", "amount", "method", "upi_last4"] }) as unknown as Promise<{ order_id: string; status: RefundView["status"]; amount: unknown; method: "original" | "upi"; upi_last4: string | null }[]>,
  ])
  for (const p of packages) {
    const latest = cancellations.find((c) => c.order_id === p.order_id)
    const refund = refunds.find((r) => r.order_id === p.order_id)
    out.set(p.order_id, {
      option: shopperCancelOption(p.status, latest?.status === "requested"),
      status: latest?.status ?? null,
      reason: latest ? CANCEL_REASON_LABEL[latest.reason] ?? null : null,
      note: latest?.status === "rejected" ? latest.decision_note : null,
      refund: refund ? refundView(refund) : null,
    })
  }
  return out
}

type PackageLike = { order_id: string; status: string; return_until: string | null }

/** Adds the group status and each package's cancel state to GET /store/v1/orders. */
export async function withCareList<T extends { orders: { packages: PackageLike[] }[] }>(container: MedusaContainer, page: T) {
  const views = await cancelViews(container, page.orders.flatMap((o) => o.packages))
  const today = todayIst()
  return {
    ...page,
    orders: page.orders.map((o) => {
      const status = groupStatus(o.packages, today)
      return { ...o, status, status_label: GROUP_LABEL[status], packages: o.packages.map((p) => ({ ...p, cancel: views.get(p.order_id) ?? null })) }
    }),
  }
}

/** Adds the group status and each package's cancel state to GET /store/v1/orders/:id. */
export async function withCareDetail<T extends { packages: PackageLike[] }>(container: MedusaContainer, order: T) {
  const views = await cancelViews(container, order.packages)
  const status = groupStatus(order.packages)
  return { ...order, status, status_label: GROUP_LABEL[status], packages: order.packages.map((p) => ({ ...p, cancel: views.get(p.order_id) ?? null })) }
}
