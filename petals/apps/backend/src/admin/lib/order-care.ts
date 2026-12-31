import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/* Package cancellations and refunds (#44) through /admin/v1/packages, /package-cancellations and /package-refunds. */

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
  return body as T
}

export type RefundRow = { id: string; order_id: string; kind: "cancellation" | "return" | "undelivered"; method: "original" | "upi"; amount: number; currency_code: string; status: "pending" | "processing" | "refunded" | "failed" | "pending_payout"; attempts: number; error: string | null; upi_last4: string | null; payout_reference: string | null; refunded_at: string | null; created_at: string; breakdown?: RefundBreakdown | null }
export type CancellationRow = { id: string; order_id: string; status: "requested" | "cancelled" | "rejected"; stage: "placed" | "packed"; reason: string; reason_label: string; note: string | null; requested_by: "shopper" | "admin" | "seller" | "system"; decision_note: string | null; created_at: string; decided_at: string | null }
export type PackagePanel = { order_id: string; group_id: string; checkout_order_id: string; status: string; cod: boolean; allocation: number; currency_code: string; cancellable: boolean; cancellations: CancellationRow[]; refunds: RefundRow[] }

export const REFUND_LABEL: Record<RefundRow["status"], string> = { pending: "Waiting", processing: "On the way", refunded: "Refunded", failed: "Refund failed", pending_payout: "To pay out (UPI)" }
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

/* What refused cash on delivery packages cost (#271), through /admin/v1/refusal-charges. */
export type RefusalRow = { id: string; order_id: string; order_number: string; customer_id: string | null; amount: number; seller_share: number; status: "not_charged" | "owed" | "paid" | "waived"; note: string | null; paid_at: string | null; created_at: string }
export const REFUSAL_LABEL: Record<RefusalRow["status"], string> = { owed: "On the next order", paid: "Paid", waived: "Waived", not_charged: "Only recorded" }
export const REFUSAL_COLOR: Record<RefusalRow["status"], "orange" | "green" | "grey"> = { owed: "orange", paid: "green", waived: "grey", not_charged: "grey" }
export const useRefusals = (status: string, offset: number) =>
  useQuery({ queryKey: ["sbm-refusals", status, offset], queryFn: () => call<{ charges: RefusalRow[]; count: number }>(`/admin/v1/refusal-charges?limit=${PAGE}&offset=${offset}${status === "all" ? "" : `&status=${status}`}`) })
export const useWaiveRefusal = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) => call(`/admin/v1/refusal-charges/${id}/waive`, { method: "POST", body: JSON.stringify({ note }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sbm-refusals"] }),
  })
}

/* Returns (#45) through /admin/v1/returns and the customer's return risk. */
export type RiskLevel = "low" | "medium" | "high"
export const RISK_COLOR: Record<RiskLevel, "green" | "orange" | "red"> = { low: "green", medium: "orange", high: "red" }
export const RISK_LABEL: Record<RiskLevel, string> = { low: "Low risk", medium: "Medium risk", high: "High risk" }
export type ReturnListRow = { id: string; order_id: string; status: string; label: string; refund_method: "original" | "upi"; risk_level: RiskLevel; risk_reasons: string[] | null; item_count: number; created_at: string }
export type ReturnDetail = ReturnListRow & {
  moves: string[]
  decision_note: string | null
  reply_by: string | null
  seller_decision: "approved" | "rejected" | null
  seller_note: string | null
  appeal_note: string | null
  upi_last4: string | null
  pickup_address: Record<string, string | null> | null
  history: { status: string; at: string; by: string }[] | null
  items: { id: string; title: string; quantity: number; reason_label: string; note: string | null; amount: number; photo_ids: string[] }[]
  refund: RefundRow | null
}
export const MOVE_LABEL: Record<string, string> = {
  approved: "Approve",
  team_review: "Send to team review",
  rejected: "Reject",
  pickup_scheduled: "Pickup scheduled",
  picked_up: "Picked up",
  received: "Received by the seller",
  accepted: "Accept and refund",
  claim_raised: "Raise a claim and refund",
  cancelled: "Cancel return",
  closed: "Close",
}
export const NOTE_MOVES = ["rejected", "claim_raised", "closed", "cancelled"]

export const useReturns = (status: string, risk: string, offset: number) =>
  useQuery({ queryKey: ["sbm-returns", status, risk, offset], queryFn: () => call<{ returns: ReturnListRow[]; count: number }>(`/admin/v1/returns?limit=${PAGE}&offset=${offset}${status === "all" ? "" : `&status=${status}`}${risk === "all" ? "" : `&risk=${risk}`}`) })
export const useReturn = (id: string | null) =>
  useQuery({ queryKey: ["sbm-return", id], enabled: !!id, queryFn: () => call<{ return: ReturnDetail }>(`/admin/v1/returns/${id}`).then((b) => b.return) })
export const useMoveReturn = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...b }: { id: string; to: string; note?: string }) => call<{ return: { status: string } }>(`/admin/v1/returns/${id}/status`, { method: "POST", body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries(),
  })
}
export const useMarkPaid = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, reference }: { id: string; reference: string }) => call(`/admin/v1/package-refunds/${id}/paid`, { method: "POST", body: JSON.stringify({ reference }) }),
    onSuccess: () => qc.invalidateQueries(),
  })
}
export const revealUpi = (refundId: string) => call<{ upi_id: string }>(`/admin/v1/package-refunds/${refundId}/upi`).then((b) => b.upi_id)
export const useReturnRisk = (customerId: string) =>
  useQuery({ queryKey: ["sbm-return-risk", customerId], queryFn: () => call<{ risk: { level: RiskLevel; score: number; reasons: string[]; signals: Record<string, number> } }>(`/admin/v1/customers/${customerId}/return-risk`).then((b) => b.risk) })

export const REFUND_KIND = { cancellation: "Cancellation", return: "Return", undelivered: "Not delivered" } as const

/** How a refund was worked out (#267): what was paid, and what the shopper bears. */
export type RefundBreakdown = { case: string; items: number; delivery: number; return_courier: number; gateway: number }
export const breakdownText = (b: RefundBreakdown) =>
  [`Items ${rupees(b.items)}`, b.delivery ? `delivery ${rupees(b.delivery)}` : null, b.return_courier ? `less courier back ${rupees(b.return_courier)}` : null, b.gateway ? `less payment charge ${rupees(b.gateway)}` : null].filter(Boolean).join(" · ")
