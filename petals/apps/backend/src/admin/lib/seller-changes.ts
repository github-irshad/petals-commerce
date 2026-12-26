import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/* Settings changes sellers ask for (#131) through /admin/v1/seller-changes. */

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
  return body as T
}

export type ChangeKind = "bank" | "business" | "close"
export type ChangeListRow = { id: string; kind: ChangeKind; status: string; requested_at: string; decided_at: string | null; decision_note: string | null; details: Record<string, string | null>; seller: { id: string; display_name: string; status: string } | null }
export type ChangeDetail = ChangeListRow & {
  owner: { name: string | null; email: string; phone: string | null } | null
  current: Record<string, string | null> | null
  asked: Record<string, string | null> | null
  payouts_held_until: string | null
  closing_blockers: { text: string }[]
}
export const KIND_LABEL: Record<ChangeKind, string> = { bank: "Bank account", business: "Business details", close: "Close account" }
export const PAGE = 20

export const useSellerChanges = (status: string, offset: number) =>
  useQuery({ queryKey: ["sbm-seller-changes", status, offset], queryFn: () => call<{ changes: ChangeListRow[]; count: number }>(`/admin/v1/seller-changes?status=${status}&limit=${PAGE}&offset=${offset}`) })
// Full account numbers: dropped from memory as soon as the drawer closes.
export const useSellerChange = (id: string | null) =>
  useQuery({ queryKey: ["sbm-seller-change", id], enabled: !!id, gcTime: 0, queryFn: () => call<{ change: ChangeDetail }>(`/admin/v1/seller-changes/${id}`).then((b) => b.change) })
export const useDecideSellerChange = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...b }: { id: string; action: "approve" | "reject"; note?: string }) => call(`/admin/v1/seller-changes/${id}/decision`, { method: "POST", body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries(),
  })
}
