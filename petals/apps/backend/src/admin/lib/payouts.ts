import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/* Seller payouts (#121) through /admin/v1/payouts. Records only: nothing here moves money. */

export type PayoutStatus = "scheduled" | "processing" | "paid" | "failed"
export type AdminPayout = {
  id: string
  seller: { id: string; name: string | null; hold: "bank_check" | "no_bank" | "suspended" | null }
  day: string
  orders: number
  sales: number
  fees: number
  other: number
  amount: number
  status: PayoutStatus
  bank_last4: string
  reference: string | null
  note: string | null
  moves: PayoutStatus[]
}
export type PayoutMove = { to: "processing" | "scheduled" } | { to: "paid"; reference: string } | { to: "failed"; note: string }
export const PAYOUT_LABEL: Record<PayoutStatus, string> = { scheduled: "To pay", processing: "Sent", paid: "Paid", failed: "Failed" }
export const PAYOUT_COLOR = { scheduled: "orange", processing: "blue", paid: "green", failed: "red" } as const
export const HOLD_LABEL = { bank_check: "New bank account being checked", no_bank: "No bank account", suspended: "Suspended" } as const
export const PAGE = 20

export async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { credentials: "include", headers: { "content-type": "application/json" }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(out?.message ?? "") || "Something went wrong. Please try again.")
  return out as T
}

export const usePayouts = (status: string, offset: number) =>
  useQuery({ queryKey: ["sbm-payouts", status, offset], queryFn: () => call<{ payouts: AdminPayout[]; count: number }>(`/admin/v1/payouts?limit=${PAGE}&offset=${offset}${status === "all" ? "" : `&status=${status}`}`) })

const usePost = <B, R>(url: (b: B) => string, body: (b: B) => unknown) => {
  const client = useQueryClient()
  return useMutation({ mutationFn: (b: B) => call<R>(url(b), body(b)), onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-payouts"] }) })
}
export const useMovePayout = () => usePost<{ id: string; move: PayoutMove }, unknown>(({ id }) => `/admin/v1/payouts/${id}/status`, ({ move }) => move)
export const useRunPayouts = () => usePost<void, { run: { settled: number; failed: number; payouts: number; held: number } }>(() => "/admin/v1/payouts/run", () => ({}))
export const useAddAdjustment = () => usePost<{ seller_id: string; amount: number; note: string; order_id?: string; idempotency_key: string }, unknown>(() => "/admin/v1/payout-adjustments", (b) => b)
