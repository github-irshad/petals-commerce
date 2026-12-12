import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { moveListingWorkflow } from "../../../../../../workflows/product-listing"

/** POST /seller/v1/products/:id/submit: send a draft, sent-back or inactive product for review. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const { result } = await moveListingWorkflow(req.scope).run({
    input: { product_id: req.params.id, move: "submit", actor: sellerUserId, actor_type: "seller", seller_id: sellerId },
  })
  res.json({ listing: { status: result.status } })
}
