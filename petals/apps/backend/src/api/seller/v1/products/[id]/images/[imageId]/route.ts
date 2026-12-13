import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../../../lib/seller-context"
import { setSellerProductPhotosWorkflow } from "../../../../../../../workflows/seller-product"

/** DELETE /seller/v1/products/:id/images/:imageId: remove a photo. A live product goes back to review. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const { result } = await setSellerProductPhotosWorkflow(req.scope).run({
    input: { seller_id: sellerId, seller_user_id: sellerUserId, product_id: req.params.id, remove_image_id: req.params.imageId },
  })
  res.json({ removed: req.params.imageId, back_to_review: result.back_to_review })
}
