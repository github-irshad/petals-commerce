import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { ownSellerOrder } from "../../../../../../lib/seller-orders"
import { acceptPackageWorkflow } from "../../../../../../workflows/accept-package"

/** POST /seller/v1/orders/:id/accept: the seller will pack this order (#113). Accepting twice is harmless. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const { order_id } = await ownSellerOrder(req.scope, sellerId, req.params.id)
  await acceptPackageWorkflow(req.scope).run({ input: { order_id, seller_id: sellerId, seller_user_id: sellerUserId } })
  res.json({ order: await ownSellerOrder(req.scope, sellerId, order_id) })
}
