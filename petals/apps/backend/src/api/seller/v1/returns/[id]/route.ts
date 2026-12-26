import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sellerReturnDetail } from "../../../../../lib/order-care/seller-returns"
import { getSellerContext } from "../../../../../lib/seller-context"

/** GET /seller/v1/returns/:id: one of the seller's own returns (#127). Not theirs: 404. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  res.setHeader("Cache-Control", "private, no-store")
  res.json({ return: await sellerReturnDetail(req.scope, sellerId, req.params.id) })
}
