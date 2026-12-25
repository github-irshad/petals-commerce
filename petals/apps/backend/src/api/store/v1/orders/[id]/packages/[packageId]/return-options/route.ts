import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { ownPackage } from "../../../../../../../../lib/order-care/package"
import { returnForm } from "../../../../../../../../lib/order-care/returns"
import { returnRisk } from "../../../../../../../../lib/order-care/risk"

/**
 * GET /store/v1/orders/:id/packages/:packageId/return-options (#183): can
 * this delivered package be returned now, which items (and how many), the
 * reasons, photo rules, pickup addresses and how the refund is paid. The
 * risk level itself is never shown; only whether photos are needed.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const customerId = req.auth_context.actor_id
  const pkg = await ownPackage(req.scope, customerId, req.params.id, req.params.packageId)
  if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
  const risk = await returnRisk(req.scope, customerId)
  res.json({ return_options: await returnForm(req.scope, pkg, customerId, risk) })
}
