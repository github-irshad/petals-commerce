import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/* Package cancellations and refunds (#44) through /admin/v1/packages, /package-cancellations and /package-refunds. */

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
  return body as T
}

export type RefundRow = { id: string; order_id: string; kind: "cancellation" | "return"; method: "original" | "upi"; amount: number; currency_code: string; status: "pending" | "processing" | "refunded" | "failed" | "pending_payout"; attempts: number; error: string | null; upi_last4: string | null; payout_reference: string | null; refunded_at: string | null; created_at: string }
export type CancellationRow = { id: string; order_id: string; status: "requested" | "cancelled" | "rejected"; stage: "placed" | "packed"; reason: string; reason_label: string; note: string | null; requested_by: "shopper" | "admin"; decision_note: string | null; created_at: string; decided_at: string | null }
export type PackagePanel = { order_id: string; group_id: string; checkout_order_id: string; status: string; cod: boolean; allocation: number; currency_code: string; cancellable: boolean; cancellations: CancellationRow[]; refunds: RefundRow[] }

export const REFUND_LABEL: Record<RefundRow["status"], string> = { pending: "Waiting", processing: "Refunding", refunded: "Refunded", failed: "Refund failed", pending_payout: "To pay out (UPI)" }
export const REFUND_COLOR: Record<RefundRow["status"], "orange" | "green" | "red" | "blue"> = { pending: "orange", processing: "orange", refunded: "green", failed: "red", pending_payout: "blue" }
export const ADMIN_CANCEL_REASONS: [string, string][] = [
  ["seller_cannot_fulfil", "Seller can't fulfil"],
  ["shopper_asked", "Shopper asked us"],
  ["suspected_fraud", "Suspected fraud"],
  ["other", "Something else"],
]
export const rupees = (n: number) => `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export const usePackage = (orderId: string) =>
  useQuery({
    queryKey: ["sbm-package", orderId],
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/admin/v1/packages/${orderId}`, { credentials: "include" })
      if (res.status === 404) return null
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
      return (body as { package: PackagePanel }).package
    },
  })

export const useCancelPackage = (orderId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: { reason: string; note?: string }) => call<{ refund: { status: string } | null }>(`/admin/v1/packages/${orderId}/cancel`, { method: "POST", body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries(),
  })
}

export const useDecideCancellation = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...b }: { id: string; decision: "approve" | "reject"; note?: string }) => call(`/admin/v1/package-cancellations/${id}`, { method: "POST", body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries(),
  })
}

export const useRetryRefund = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => call<{ refund: { status: string; error: string | null } | null }>(`/admin/v1/package-refunds/${id}/retry`, { method: "POST", body: "{}" }),
    onSuccess: () => qc.invalidateQueries(),
  })
}

export const PAGE = 20
export const useCancellations = (status: string, offset: number) =>
  useQuery({ queryKey: ["sbm-cancellations", status, offset], queryFn: () => call<{ cancellations: CancellationRow[]; count: number }>(`/admin/v1/package-cancellations?limit=${PAGE}&offset=${offset}${status === "all" ? "" : `&status=${status}`}`) })
export const useRefunds = (status: string, offset: number) =>
  useQuery({ queryKey: ["sbm-package-refunds", status, offset], queryFn: () => call<{ refunds: RefundRow[]; count: number }>(`/admin/v1/package-refunds?limit=${PAGE}&offset=${offset}${status === "all" ? "" : `&status=${status}`}`) })
