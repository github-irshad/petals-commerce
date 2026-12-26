/* What the audit trail keeps of one admin request (#49). */

/** Not worth a row: the admin's own screen layout, and reads sent as POST. */
const SKIP = /^\/admin\/(layouts|views|search)(\/|$)/
const ID = /^[a-z][a-z0-9]*_[A-Za-z0-9]{10,}$/
/** Short, harmless values that say what was decided. Everything else is kept as a field name only. */
const VALUES = new Set(["action", "decision", "status", "level", "type", "kind", "method", "result", "check", "role", "seller_id", "amount", "quantity", "percent", "fixed_fee", "starts_at", "currency_code"])

export type AdminAction = { action: string; entity_type: string | null; entity_id: string | null; after: Record<string, unknown> }

export function isAudited(method: string, path: string): boolean {
  return !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase()) && !SKIP.test(path)
}

/** "POST /admin/v1/sellers/sel_1/verification/decision" → admin.sellers.verification.decision on sellers sel_1. */
export function describeAdminAction(method: string, path: string, body: unknown): AdminAction {
  const parts = path.split("/").filter(Boolean).slice(1)
  if (parts[0] === "v1") parts.shift()
  const names: string[] = []
  let entity_type: string | null = null
  let entity_id: string | null = null
  for (const part of parts) {
    // Our ids, or anything that isn't a plain route word (a PIN code, a key).
    if (ID.test(part) || !/^[a-z][a-z-]*$/.test(part)) {
      if (!entity_id) {
        entity_type = names[names.length - 1] ?? null
        entity_id = part.slice(0, 100)
      }
    } else names.push(part)
  }
  const verb = method.toUpperCase() === "DELETE" ? ".deleted" : ""
  const after: Record<string, unknown> = { request: `${method.toUpperCase()} ${path}`.slice(0, 300) }
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const entries = Object.entries(body as Record<string, unknown>).slice(0, 50)
    if (entries.length) after.fields = entries.map(([k]) => k.slice(0, 60))
    const values = entries.filter(([k, v]) => VALUES.has(k) && (typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && v.length <= 60)))
    if (values.length) after.values = Object.fromEntries(values)
  }
  return { action: `admin.${names.join(".") || "request"}${verb}`, entity_type: entity_type ?? names[0] ?? null, entity_id, after }
}
