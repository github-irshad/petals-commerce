import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SUPPORT_MODULE } from "../../../../modules/support"
import type SupportModuleService from "../../../../modules/support/service"
import { adminTicketView, type AdminTicketsQueryType } from "../../../../lib/support"
import { sellerNames } from "../../../../lib/support-admin"

/**
 * GET /admin/v1/tickets?type=&status=&overdue=&limit=&offset= (#47, #185):
 * grievances and reported problems with their due dates. With a status or
 * overdue filter, the nearest due date first; resolved ones by when they
 * were resolved; otherwise newest first.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { type, status, overdue, limit, offset } = req.validatedQuery as AdminTicketsQueryType
  const support: SupportModuleService = req.scope.resolve(SUPPORT_MODULE)
  const now = new Date()
  const filters: Record<string, unknown> = {}
  if (type) filters.type = type
  if (status) filters.status = status === "open" ? ["new", "acknowledged", "waiting"] : status
  if (overdue === "true") {
    filters.$or = [
      { status: "new", acknowledge_by: { $lt: now } },
      { status: ["new", "acknowledged", "waiting"], resolve_by: { $lt: now } },
    ]
  }
  const order: Record<string, "ASC" | "DESC"> =
    status === "resolved"
      ? { resolved_at: "DESC" as const, id: "DESC" as const }
      : status || overdue === "true"
        ? { acknowledge_by: "ASC" as const, id: "ASC" as const }
        : { created_at: "DESC" as const, id: "DESC" as const }
  const [rows, count] = await support.listAndCountTickets(filters, { order, relations: ["attachments", "messages"], take: limit, skip: offset })
  const names = await sellerNames(req.scope, rows.map((t) => t.seller_id))
  res.json({ tickets: rows.map((t) => adminTicketView(t as never, now, names)), count, limit, offset })
}
