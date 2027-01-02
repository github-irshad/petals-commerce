import { keepPreviousData, useQuery } from "@tanstack/react-query"

/* The audit trail (#49) through /admin/v1/audit-events. */

export type AuditKind = "admin_action" | "price" | "refund"
export type AuditEvent = {
  id: string
  kind: AuditKind
  actor_type: "admin" | "seller" | "customer" | "system"
  actor_id: string | null
  actor_name: string | null
  action: string
  entity_type: string | null
  entity_id: string | null
  entity_name: string | null
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  ip: string | null
  user_agent: string | null
  occurred_at: string
}
export type AuditFilters = { kind: AuditKind | "all"; id: string; from: string; to: string }
export const PAGE = 20

async function load(f: AuditFilters, offset: number): Promise<{ events: AuditEvent[]; count: number }> {
  const q = new URLSearchParams({ limit: String(PAGE), offset: String(offset) })
  if (f.kind !== "all") q.set("kind", f.kind)
  for (const k of ["id", "from", "to"] as const) if (f[k]) q.set(k, f[k])
  const res = await fetch(`/admin/v1/audit-events?${q}`, { credentials: "include" })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(res.status === 400 ? "Check the ID and the dates." : String(body?.message ?? "") || "Something went wrong. Please try again.")
  return body
}

export const useAuditEvents = (f: AuditFilters, offset: number) =>
  useQuery({ queryKey: ["sbm-audit", f, offset], queryFn: () => load(f, offset), placeholderData: keepPreviousData })
