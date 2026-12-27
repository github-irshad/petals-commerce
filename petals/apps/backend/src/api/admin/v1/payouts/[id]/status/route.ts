import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { movePayout, type AdminMovePayoutType } from "../../../../../../lib/payouts/view"

/** POST /admin/v1/payouts/:id/status: our team records that a payout was sent, paid or failed (#121). It moves no money. */
export async function POST(req: AuthenticatedMedusaRequest<AdminMovePayoutType>, res: MedusaResponse) {
  res.json({ payout: await movePayout(req.scope, req.params.id, req.validatedBody, req.auth_context.actor_id) })
}
