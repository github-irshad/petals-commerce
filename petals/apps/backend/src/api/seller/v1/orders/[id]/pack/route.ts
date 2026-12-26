import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { ownSellerOrder } from "../../../../../../lib/seller-orders"
import { sellerPackView, type SellerPackOrderType } from "../../../../../../lib/shipping/packing"
import { packPackageWorkflow } from "../../../../../../workflows/pack-package"

/** POST /seller/v1/orders/:id/pack: the box is closed, with its size, weight and who ships it (#115). Again corrects it. */
export async function POST(req: AuthenticatedMedusaRequest<SellerPackOrderType>, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const { order_id } = await ownSellerOrder(req.scope, sellerId, req.params.id)
  await packPackageWorkflow(req.scope).run({ input: { order_id, seller_id: sellerId, seller_user_id: sellerUserId, box: req.validatedBody } })
  res.json(await sellerPackView(req.scope, sellerId, order_id))
}
