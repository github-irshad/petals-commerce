import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { myTicket } from "../../../../../../lib/support-shopper"
import { shopperMoveTicketWorkflow } from "../../../../../../workflows/support-thread"

/** POST /store/v1/tickets/:id/reopen (#186): "No, reopen" on the shopper's own resolved ticket, within SUPPORT_RULES.reopen_days. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const customerId = req.auth_context.actor_id
  await myTicket(req.scope, customerId, req.params.id)
  await shopperMoveTicketWorkflow(req.scope).run({ input: { ticket_id: req.params.id, customer_id: customerId, action: "reopen" } })
  res.json({ ticket: await myTicket(req.scope, customerId, req.params.id) })
}
