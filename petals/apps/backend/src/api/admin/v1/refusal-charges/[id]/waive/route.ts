import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { waiveRefusal, type WaiveRefusalChargeType } from "../../../../../../lib/order-care/refusals"

/** POST /admin/v1/refusal-charges/:id/waive { note } (#271): the shopper no longer owes it. The loss stays shared as it was. */
export async function POST(req: AuthenticatedMedusaRequest<WaiveRefusalChargeType>, res: MedusaResponse) {
  await waiveRefusal(req.scope, req.params.id, req.validatedBody.note, req.auth_context.actor_id)
  res.json({ id: req.params.id, status: "waived" })
}
