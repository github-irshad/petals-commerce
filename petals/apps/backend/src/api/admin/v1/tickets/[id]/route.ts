import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AdminUpdateTicketType } from "../../../../../lib/support"
import { adminTicket } from "../../../../../lib/support-admin"
import { updateSupportTicketWorkflow } from "../../../../../workflows/support-ticket"

/** GET /admin/v1/tickets/:id: one ticket with its thread, photos (ids only; download separately) and seller. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ ticket: await adminTicket(req.scope, req.params.id) })
}

/** POST /admin/v1/tickets/:id: move the status (docs/lifecycles.md §12), resolution note, internal note. */
export async function POST(req: AuthenticatedMedusaRequest<AdminUpdateTicketType>, res: MedusaResponse) {
  await adminTicket(req.scope, req.params.id)
  await updateSupportTicketWorkflow(req.scope).run({ input: { id: req.params.id, ...req.validatedBody } })
  res.json({ ticket: await adminTicket(req.scope, req.params.id) })
}
