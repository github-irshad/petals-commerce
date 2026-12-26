import "server-only"
import { backend, getSellerToken } from "./session"

/** Shapes of GET /seller/v1/returns and /seller/v1/returns/:id (docs/api/openapi.json, #127). */
export const RETURN_TABS = ["to_review", "in_progress", "closed"] as const
export type ReturnTab = (typeof RETURN_TABS)[number]
export type SellerReturn = {
  id: string
  order_id: string
  order_number: string
  status: string
  label: string
  requested_at: string | null
  reply_by: string | null
  items: { id: string; title: string; variant: string | null; sku: string | null; thumbnail: string | null; quantity: number; reason: string }[]
}
export type SellerReturnDetail = Omit<SellerReturn, "items"> & {
  items: (SellerReturn["items"][number] & { note: string | null; photo_ids: string[] })[]
  can_decide: boolean
  seller_decision: "approved" | "rejected" | null
  seller_note: string | null
  team_note: string | null
  customer: { since: string | null; orders: number; other_returns: number; risk: "low" | "medium" | "high" }
}
export type SellerReturnPage = { returns: SellerReturn[]; count: number; counts: Record<ReturnTab, number>; limit: number; offset: number }

export const RETURNS_PAGE_SIZE = 20
export const RETURN_ID = /^rreq_[A-Za-z0-9]{1,60}$/

export async function getSellerReturns(tab: ReturnTab, page: number): Promise<{ state: "ok"; data: SellerReturnPage } | { state: "expired" } | { state: "error"; message: string }> {
  const token = await getSellerToken()
  if (!token) return { state: "expired" }
  const qs = new URLSearchParams({ tab, limit: String(RETURNS_PAGE_SIZE), offset: String((page - 1) * RETURNS_PAGE_SIZE) })
  const res = await backend<SellerReturnPage>(`/seller/v1/returns?${qs}`, { token })
  if (res.ok) return { state: "ok", data: res.data }
  return res.status === 401 ? { state: "expired" } : { state: "error", message: res.message }
}

export async function getSellerReturn(id: string): Promise<{ state: "ok"; data: SellerReturnDetail } | { state: "expired" } | { state: "not-found" } | { state: "error"; message: string }> {
  if (!RETURN_ID.test(id)) return { state: "not-found" }
  const token = await getSellerToken()
  if (!token) return { state: "expired" }
  const res = await backend<{ return: SellerReturnDetail }>(`/seller/v1/returns/${id}`, { token })
  if (res.ok) return { state: "ok", data: res.data.return }
  if (res.status === 404) return { state: "not-found" }
  return res.status === 401 ? { state: "expired" } : { state: "error", message: res.message }
}
