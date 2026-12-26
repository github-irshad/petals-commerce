import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../lib/seller-context"
import { sellerPackView } from "../../../../../lib/shipping/packing"

/** GET /seller/v1/orders/:id: one of the seller's own orders, ready to pack and ship (#115). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  res.setHeader("Cache-Control", "private, no-store")
  res.json(await sellerPackView(req.scope, sellerId, req.params.id))
}
