import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { shopperAppealReturn } from "../../../../../../lib/order-care/return-moves"

/** POST /store/v1/returns/:id/appeal (#127): the owner asks us, once, to look again at a rejected return. Not theirs: 404. */
export async function POST(req: AuthenticatedMedusaRequest<{ note: string }>, res: MedusaResponse) {
  if (!/^rreq_[A-Za-z0-9]{1,60}$/.test(req.params.id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Return not found.")
  res.json({ return: await shopperAppealReturn(req.scope, req.params.id, req.auth_context.actor_id, req.validatedBody.note) })
}
