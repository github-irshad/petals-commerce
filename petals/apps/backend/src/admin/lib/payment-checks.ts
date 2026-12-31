import { useQuery } from "@tanstack/react-query"

/** Payments refunded because they had no order (board #208), via /admin/v1/payment-checks/refunds. */
export type RefundStatus = "pending" | "refunded" | "failed"
export type OrphanRefund = {
  id: string
  provider: string
  provider_payment_id: string
  provider_order_id: string | null
  cart_id: string | null
  amount: number
  currency: string
  reason: string
  status: RefundStatus
  provider_refund_id: string | null
  error: string | null
  attempts: number
  created_at: string
  updated_at: string
}
export const REFUND_STATUS: Record<RefundStatus, string> = { pending: "On the way", refunded: "Refunded", failed: "Refund failed" }
export const REFUND_PAGE_SIZE = 20

export const useOrphanRefunds = (status: RefundStatus | "all", offset: number) =>
  useQuery({
    queryKey: ["sbm-orphan-refunds", status, offset],
    queryFn: async () => {
      const res = await fetch(`/admin/v1/payment-checks/refunds?limit=${REFUND_PAGE_SIZE}&offset=${offset}${status === "all" ? "" : `&status=${status}`}`, { credentials: "include" })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
      return body as { refunds: OrphanRefund[]; count: number }
    },
  })
