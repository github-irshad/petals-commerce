import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { z } from "@medusajs/framework/zod"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { ownSellerOrder } from "../../../../../../lib/seller-orders"
import type { SellerDeclineOrder } from "../../../../../../lib/order-care/cancel"
import { cancelPackageWorkflow } from "../../../../../../workflows/cancel-package"

/**
 * POST /seller/v1/orders/:id/decline: the seller can't fulfil this order
 * (#113, lifecycles §4). It is cancelled, its stock hold released and the
 * shopper refunded in full.
 */
export async function POST(req: AuthenticatedMedusaRequest<z.infer<typeof SellerDeclineOrder>>, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const { order_id } = await ownSellerOrder(req.scope, sellerId, req.params.id)
  const { reason, note } = req.validatedBody
  await cancelPackageWorkflow(req.scope).run({ input: { order_id, by: "seller", seller_id: sellerId, actor_id: sellerUserId, reason, note: note ?? null } })
  res.json({ order: await ownSellerOrder(req.scope, sellerId, order_id) })
}
