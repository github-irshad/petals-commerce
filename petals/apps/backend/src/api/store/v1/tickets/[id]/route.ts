import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { myTicket } from "../../../../../lib/support-shopper"

/** GET /store/v1/tickets/:id (#186): one of the shopper's own tickets with its thread. Anyone else's is a 404. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ ticket: await myTicket(req.scope, req.auth_context.actor_id, req.params.id) })
}
