import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { parseChangeId, type AdminSellerChangeDecisionType } from "../../../../../../lib/seller-changes"
import { decideSellerChangeWorkflow } from "../../../../../../workflows/seller-change"

/** POST /admin/v1/seller-changes/:id/decision: approve it, or refuse with a reason the seller sees (#131). */
export async function POST(req: AuthenticatedMedusaRequest<AdminSellerChangeDecisionType>, res: MedusaResponse) {
  const { action, note } = req.validatedBody
  const { result } = await decideSellerChangeWorkflow(req.scope).run({ input: { change_id: parseChangeId(req.params.id), action, note, actor_id: req.auth_context.actor_id } })
  res.json({ change: { id: result.id, status: result.status } })
}
