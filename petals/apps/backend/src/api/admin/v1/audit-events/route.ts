import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { actorNames, auditFilters, itemNames, type AuditEventsQueryType } from "../../../../lib/audit/view"
import { AUDIT_LOG_MODULE } from "../../../../modules/audit-log"
import type AuditLogModuleService from "../../../../modules/audit-log/service"

/**
 * GET /admin/v1/audit-events?kind=&id=&from=&to=&limit=&offset= (#49):
 * admin actions, price changes and refunds, newest first. Read-only: there
 * is no route that writes, changes or deletes an event.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const q = req.validatedQuery as AuditEventsQueryType
  const audit: AuditLogModuleService = req.scope.resolve(AUDIT_LOG_MODULE)
  const [rows, count] = await audit.listAndCountAuditEvents(auditFilters(q), {
    select: ["id", "kind", "actor_type", "actor_id", "action", "entity_type", "entity_id", "before", "after", "ip", "user_agent", "occurred_at"],
    order: { occurred_at: "DESC", id: "DESC" },
    take: q.limit,
    skip: q.offset,
  })
  const [names, items] = await Promise.all([actorNames(req.scope, rows), itemNames(req.scope, rows)])
  res.setHeader("Cache-Control", "no-store")
  res.json({
    events: rows.map(({ id, kind, actor_type, actor_id, action, entity_type, entity_id, before, after, ip, user_agent, occurred_at }) => ({
      id, kind, actor_type, actor_id, actor_name: names.get(actor_id ?? "") ?? null, action, entity_type, entity_id, entity_name: items.get(entity_id ?? "") ?? null, before, after, ip, user_agent, occurred_at,
    })),
    count,
    limit: q.limit,
    offset: q.offset,
  })
}
