import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { myTicket } from "../../../../../../lib/support-shopper"
import { shopperMoveTicketWorkflow } from "../../../../../../workflows/support-thread"

/** POST /store/v1/tickets/:id/solve (#186): "Mark as solved" on the shopper's own open ticket. Safe to repeat. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const customerId = req.auth_context.actor_id
  await myTicket(req.scope, customerId, req.params.id)
  await shopperMoveTicketWorkflow(req.scope).run({ input: { ticket_id: req.params.id, customer_id: customerId, action: "solve" } })
  res.json({ ticket: await myTicket(req.scope, customerId, req.params.id) })
}
