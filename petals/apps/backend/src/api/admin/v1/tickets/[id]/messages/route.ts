import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SUPPORT_MODULE } from "../../../../../../modules/support"
import type SupportModuleService from "../../../../../../modules/support/service"
import { adminTicketView, type AdminReplyType } from "../../../../../../lib/support"
import { replyToTicketWorkflow } from "../../../../../../workflows/support-thread"

/**
 * POST /admin/v1/tickets/:id/messages (#186): our team replies. The ticket
 * then waits for the shopper, who gets a "you have a reply" email at their
 * confirmed email (never the reply text).
 */
export async function POST(req: AuthenticatedMedusaRequest<AdminReplyType>, res: MedusaResponse) {
  if (!/^tkt_[A-Za-z0-9]{1,60}$/.test(req.params.id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ticket not found.")
  await replyToTicketWorkflow(req.scope).run({ input: { ticket_id: req.params.id, author_type: "team", author_id: req.auth_context.actor_id, body: req.validatedBody.body } })
  const support: SupportModuleService = req.scope.resolve(SUPPORT_MODULE)
  const [row] = await support.listTickets({ id: req.params.id }, { relations: ["attachments", "messages"], take: 1 })
  res.status(201).json({ ticket: adminTicketView(row as never) })
}
