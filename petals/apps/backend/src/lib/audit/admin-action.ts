/* What the audit trail keeps of one admin request (#49). */

/** Not worth a row: the admin's own screen layout, and reads sent as POST. */
const SKIP = /^\/admin\/(layouts|views|search)(\/|$)/i
const ID = /^[a-z][a-z0-9]*_[A-Za-z0-9]{10,}$/
/** Short, harmless values that say what was decided. Everything else is kept as a field name only. */
const VALUES = new Set(["action", "decision", "status", "level", "type", "kind", "method", "result", "check", "role", "seller_id", "amount", "quantity", "percent", "fixed_fee", "starts_at", "currency_code"])

export type AdminAction = { action: string; entity_type: string | null; entity_id: string | null; after: Record<string, unknown> }

export function isAudited(method: string, path: string): boolean {
  return !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase()) && !SKIP.test(path)
}

const decoded = (part: string) => {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/** "POST /admin/v1/sellers/sel_1/verification/decision" → admin.sellers.verification.decision on sellers sel_1. */
export function describeAdminAction(method: string, path: string, body: unknown): AdminAction {
  // The router ignores case and decodes ids, so do the same before reading them.
  const parts = path.split("/").filter(Boolean).slice(1).map(decoded)
  if (parts[0]?.toLowerCase() === "v1") parts.shift()
  const names: string[] = []
  const ids: { type: string | null; id: string; known: boolean }[] = []
  for (const part of parts) {
    // Our ids, or anything that isn't a plain route word (a PIN code, a key).
    const known = ID.test(part)
    if (known || !/^[a-z][a-z-]*$/i.test(part)) ids.push({ type: names[names.length - 1] ?? null, id: part.slice(0, 100), known })
    else names.push(part.toLowerCase())
  }
  const main = ids.find((i) => i.known) ?? ids[0]
  const verb = method.toUpperCase() === "DELETE" ? ".deleted" : ""
  const after: Record<string, unknown> = { request: `${method.toUpperCase()} ${path}`.slice(0, 300) }
  if (ids.length > 1) after.ids = ids.map((i) => i.id)
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const entries = Object.entries(body as Record<string, unknown>).slice(0, 50)
    if (entries.length) after.fields = entries.map(([k]) => k.slice(0, 60))
    const values = entries.filter(([k, v]) => VALUES.has(k) && (typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && v.length <= 60)))
    if (values.length) after.values = Object.fromEntries(values)
  }
  return { action: `admin.${names.join(".") || "request"}${verb}`, entity_type: main?.type ?? names[0] ?? null, entity_id: main?.id ?? null, after }
}
