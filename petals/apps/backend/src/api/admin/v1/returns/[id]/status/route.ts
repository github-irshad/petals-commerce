import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { teamMoveReturn } from "../../../../../../lib/order-care/return-moves"
import type { ReturnStatus } from "../../../../../../lib/order-care/returns"

/**
 * POST /admin/v1/returns/:id/status (#45): our team moves a return one step
 * (lifecycles §6): a return the seller rejected or didn't answer (#127), then
 * pickup and refund.
 * Moves not allowed from the current status: 400. accepted / claim_raised
 * refund the returned items (online at once; COD as a UPI payout for ops).
 */
export async function POST(req: AuthenticatedMedusaRequest<{ to: ReturnStatus; note?: string }>, res: MedusaResponse) {
  if (!/^rreq_[A-Za-z0-9]{1,60}$/.test(req.params.id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Return not found.")
  const { to, note } = req.validatedBody as { to: ReturnStatus; note?: string }
  res.json({ return: await teamMoveReturn(req.scope, req.params.id, to, req.auth_context.actor_id, note) })
}
