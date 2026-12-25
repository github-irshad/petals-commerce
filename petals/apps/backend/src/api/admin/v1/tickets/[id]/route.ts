import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SUPPORT_MODULE } from "../../../../../modules/support"
import type SupportModuleService from "../../../../../modules/support/service"
import { adminTicketView, type AdminUpdateTicketType } from "../../../../../lib/support"
import { updateSupportTicketWorkflow } from "../../../../../workflows/support-ticket"

async function one(req: AuthenticatedMedusaRequest) {
  const support: SupportModuleService = req.scope.resolve(SUPPORT_MODULE)
  const [row] = /^tkt_[A-Za-z0-9]{1,60}$/.test(req.params.id) ? await support.listTickets({ id: req.params.id }, { relations: ["attachments", "messages"], take: 1 }) : []
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ticket not found.")
  return adminTicketView(row as never)
}

/** GET /admin/v1/tickets/:id: one ticket with its photos (ids only; download separately). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ ticket: await one(req) })
}

/** POST /admin/v1/tickets/:id: move the status (new → acknowledged → resolved, docs/lifecycles.md §12), resolution note, internal note. */
export async function POST(req: AuthenticatedMedusaRequest<AdminUpdateTicketType>, res: MedusaResponse) {
  await one(req)
  await updateSupportTicketWorkflow(req.scope).run({ input: { id: req.params.id, ...req.validatedBody } })
  res.json({ ticket: await one(req) })
}
