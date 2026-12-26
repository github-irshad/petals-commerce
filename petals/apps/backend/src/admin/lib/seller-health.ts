import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/* Seller performance (#129) through /admin/v1/seller-health, /sellers/:id/health and /seller-standards. */

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
  return body as T
}

export type Level = "warning" | "restricted" | "paused" | "suspended"
export type View = "attention" | "appeals" | "all"
export type HealthRow = {
  id: string
  display_name: string
  status: string
  active: { id: string; level: Level; starts_at: string; appeal_status: string | null } | null
  slipped: { key: string; label: string; rate: number | null; target: number }[]
}
export type Step = {
  id: string
  level: Level
  reason: string
  starts_at: string
  ended_at: string | null
  ended_reason: string | null
  appeal: { status: "open" | "accepted" | "rejected"; text: string; sent_at: string; note: string | null } | null
}
export type HealthDetail = {
  seller: { id: string; display_name: string; status: string }
  performance: {
    computed_at: string
    min_orders: number
    metrics: { key: string; label: string; days: number; kind: "max" | "min"; rate: number | null; count: number; total: number; target: number; state: "ok" | "slipped" | "too_few" | "none" }[]
    active: Step | null
    history: Step[]
  }
}
export type Rules = { targets: Record<string, number>; min_orders: number; restrict_after_days: number; pause_after_days: number }

export const LEVEL_LABEL: Record<Level, string> = { warning: "Warning", restricted: "Listings restricted", paused: "Paused", suspended: "Suspended" }
export const PAGE = 20

export const useSellerHealthList = (view: View, offset: number) =>
  useQuery({ queryKey: ["sbm-seller-health", view, offset], queryFn: () => call<{ sellers: HealthRow[]; count: number }>(`/admin/v1/seller-health?view=${view}&limit=${PAGE}&offset=${offset}`) })
export const useSellerHealth = (id: string | null) =>
  useQuery({ queryKey: ["sbm-seller-health-one", id], enabled: !!id, queryFn: () => call<HealthDetail>(`/admin/v1/sellers/${id}/health`) })
export const useSellerStandards = () => useQuery({ queryKey: ["sbm-seller-standards"], queryFn: () => call<{ rules: Rules }>("/admin/v1/seller-standards").then((b) => b.rules) })

function usePost<T>(url: (v: T) => string, body: (v: T) => unknown) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (v: T) => call(url(v), { method: "POST", body: JSON.stringify(body(v)) }), onSuccess: () => qc.invalidateQueries() })
}
export const useSetLevel = () => usePost<{ id: string; level: Level | "lifted"; reason: string }>((v) => `/admin/v1/sellers/${v.id}/health/actions`, ({ level, reason }) => ({ level, reason }))
export const useDecideAppeal = () => usePost<{ id: string; decision: "accept" | "reject"; note: string }>((v) => `/admin/v1/seller-health/appeals/${v.id}`, ({ decision, note }) => ({ decision, note }))
export const useSaveStandards = () => usePost<Rules>(() => "/admin/v1/seller-standards", (v) => v)
