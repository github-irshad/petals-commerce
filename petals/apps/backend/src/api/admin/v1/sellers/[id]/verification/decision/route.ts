import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { decideSellerApplicationWorkflow } from "../../../../../../../workflows/seller-verification"
import { parseSellerId, type AdminSellerDecisionType } from "../../../validators"

/** POST /admin/v1/sellers/:id/verification/decision: approve, or send back with a note. */
export async function POST(req: AuthenticatedMedusaRequest<AdminSellerDecisionType>, res: MedusaResponse) {
  const { result } = await decideSellerApplicationWorkflow(req.scope).run({
    input: { ...req.validatedBody, seller_id: parseSellerId(req.params.id), admin_id: req.auth_context.actor_id },
  })
  res.json({ status: result.status })
}
