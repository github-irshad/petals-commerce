import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { shopperCancelReturn } from "../../../../../../lib/order-care/return-moves"

/** POST /store/v1/returns/:id/cancel (#45): the owner cancels their return before the courier picks it up. Not theirs: 404. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  if (!/^rreq_[A-Za-z0-9]{1,60}$/.test(req.params.id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Return not found.")
  res.json({ return: await shopperCancelReturn(req.scope, req.params.id, req.auth_context.actor_id) })
}
