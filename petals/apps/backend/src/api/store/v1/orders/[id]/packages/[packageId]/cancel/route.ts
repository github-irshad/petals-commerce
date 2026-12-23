import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { requestCancellation } from "../../../../../../../../lib/order-care/cancel"
import { ownPackage } from "../../../../../../../../lib/order-care/package"
import { cancelPackageWorkflow } from "../../../../../../../../workflows/cancel-package"

type Body = { reason: string; note?: string }

/**
 * POST /store/v1/orders/:id/packages/:packageId/cancel (#44, lifecycles §4):
 * the owner cancels a placed package straight away (full refund of its share
 * for online payments; nothing to refund for COD), or asks us to cancel a
 * packed one. A shipped package can't be cancelled. Not the owner's: 404.
 */
export async function POST(req: AuthenticatedMedusaRequest<Body>, res: MedusaResponse) {
  const customerId = req.auth_context.actor_id
  const pkg = await ownPackage(req.scope, customerId, req.params.id, req.params.packageId)
  if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
  const { reason, note } = req.validatedBody as Body
  if (pkg.status === "packed") {
    await requestCancellation(req.scope, { order_id: pkg.order_id, customer_id: customerId, reason, note: note ?? null })
    return res.json({ package: { order_id: pkg.order_id, cancellation: "requested", refund: null } })
  }
  const { result } = await cancelPackageWorkflow(req.scope).run({ input: { order_id: pkg.order_id, by: "shopper", actor_id: customerId, reason, note: note ?? null } })
  res.json({ package: { order_id: pkg.order_id, cancellation: "cancelled", refund: result.refund ? { status: result.refund.status === "refunded" ? "refunded" : "pending", amount: result.refund.amount } : null } })
}
