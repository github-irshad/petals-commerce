import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { loadPackage } from "../../../../../../lib/order-care/package"
import { cancelPackageWorkflow } from "../../../../../../workflows/cancel-package"

type Body = { reason: string; note?: string }

/**
 * POST /admin/v1/packages/:id/cancel (#44): the team cancels a placed or
 * packed (not picked up) package, e.g. the seller can't fulfil it. Full
 * refund of its share for online payments. Shipped packages: 400.
 */
export async function POST(req: AuthenticatedMedusaRequest<Body>, res: MedusaResponse) {
  const pkg = /^order_[A-Za-z0-9]{1,60}$/.test(req.params.id) ? await loadPackage(req.scope, req.params.id) : null
  if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not a package of a grouped order.")
  const { reason, note } = req.validatedBody as Body
  const { result } = await cancelPackageWorkflow(req.scope).run({ input: { order_id: pkg.order_id, by: "admin", actor_id: req.auth_context.actor_id, reason, note: note ?? null } })
  res.json({ cancellation_id: result.cancellation_id, refund: result.refund })
}
