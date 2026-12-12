import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { moveListingWorkflow } from "../../../../../../../workflows/product-listing"
import type { AdminListingDecisionType } from "../../../validators"

/** POST /admin/v1/products/:id/listing/decision: approve, send back (with a reason) or deactivate. */
export async function POST(req: AuthenticatedMedusaRequest<AdminListingDecisionType>, res: MedusaResponse) {
  const { action, reason } = req.validatedBody
  const { result } = await moveListingWorkflow(req.scope).run({
    input: { product_id: req.params.id, move: action, actor: req.auth_context.actor_id, actor_type: "admin", reason: reason ?? null },
  })
  res.json({ listing: { status: result.status } })
}
