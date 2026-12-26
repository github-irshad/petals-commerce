import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AdminSellerHealthActionType } from "../../../../../../../lib/seller-health/rules"
import { setSellerLevelWorkflow } from "../../../../../../../workflows/seller-health"
import { parseSellerId } from "../../../validators"

/** POST /admin/v1/sellers/:id/health/actions: warn, restrict, pause, suspend or lift by hand, with a reason the seller sees (#129). */
export async function POST(req: AuthenticatedMedusaRequest<AdminSellerHealthActionType>, res: MedusaResponse) {
  const { level, reason } = req.validatedBody
  await setSellerLevelWorkflow(req.scope).run({ input: { seller_id: parseSellerId(req.params.id), level, reason, by: req.auth_context.actor_id } })
  res.json({ level })
}
