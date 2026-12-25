import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { myOrderDetail } from "../../../../../lib/shopper-orders"
import { withCareDetail } from "../../../../../lib/order-care/shopper-view"

/**
 * GET /store/v1/orders/:id (#182): one checkout for its owner, package by
 * package: status timeline, courier and tracking number when there is one,
 * items with whether they can be returned, the delivery address and the
 * payment summary. `id` is the order Medusa placed from the bag (as in the
 * orders list and the confirmation page). Someone else's order is a 404.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const order = /^order_[A-Za-z0-9]{1,60}$/.test(req.params.id) ? await myOrderDetail(req.scope, req.auth_context.actor_id, req.params.id) : null
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found.")
  res.json({ order: await withCareDetail(req.scope, order) })
}
