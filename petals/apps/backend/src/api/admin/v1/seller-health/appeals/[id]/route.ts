import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { AdminAppealDecisionType } from "../../../../../../lib/seller-health/rules"
import { SELLER_HEALTH_MODULE } from "../../../../../../modules/seller-health"
import type SellerHealthModuleService from "../../../../../../modules/seller-health/service"
import { rejectSellerAppealWorkflow, setSellerLevelWorkflow } from "../../../../../../workflows/seller-health"

/** POST /admin/v1/seller-health/appeals/:id (the step's id): accept, which lifts the step, or reject, with words for the seller (#129). */
export async function POST(req: AuthenticatedMedusaRequest<AdminAppealDecisionType>, res: MedusaResponse) {
  const { decision, note } = req.validatedBody
  const by = req.auth_context.actor_id
  if (decision === "reject") {
    await rejectSellerAppealWorkflow(req.scope).run({ input: { action_id: req.params.id, note, by } })
    return res.json({ decision })
  }
  const health: SellerHealthModuleService = req.scope.resolve(SELLER_HEALTH_MODULE)
  const [action] = await health.listSellerActions({ id: req.params.id, appeal_status: "open", ended_at: null }, { take: 1 })
  if (!action) throw new MedusaError(MedusaError.Types.NOT_FOUND, "This appeal isn't waiting for an answer.")
  const { result } = await setSellerLevelWorkflow(req.scope).run({ input: { seller_id: action.seller_id, level: "lifted", reason: note, by, expected: action.id } })
  if (!result) throw new MedusaError(MedusaError.Types.CONFLICT, "This changed a moment ago. Reload and try again.")
  res.json({ decision })
}
