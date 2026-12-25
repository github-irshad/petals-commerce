import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { AdminReplyType } from "../../../../../../lib/support"
import { adminTicket } from "../../../../../../lib/support-admin"
import { replyToTicketWorkflow } from "../../../../../../workflows/support-thread"

/**
 * POST /admin/v1/tickets/:id/messages (#186): our team replies. The ticket
 * then waits for the shopper, who gets a "you have a reply" email at their
 * confirmed email (never the reply text).
 */
export async function POST(req: AuthenticatedMedusaRequest<AdminReplyType>, res: MedusaResponse) {
  if (!/^tkt_[A-Za-z0-9]{1,60}$/.test(req.params.id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ticket not found.")
  await replyToTicketWorkflow(req.scope).run({ input: { ticket_id: req.params.id, author_type: "team", author_id: req.auth_context.actor_id, body: req.validatedBody.body } })
  res.status(201).json({ ticket: await adminTicket(req.scope, req.params.id) })
}
