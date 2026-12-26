import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sellerDecideReturn } from "../../../../../../lib/order-care/return-moves"
import type { SellerReturnDecisionType } from "../../../../../../lib/order-care/returns"
import { sellerReturnDetail } from "../../../../../../lib/order-care/seller-returns"
import { getSellerContext } from "../../../../../../lib/seller-context"

/** POST /seller/v1/returns/:id/decision: approve, or reject with a reason our team then checks (#127). */
export async function POST(req: AuthenticatedMedusaRequest<SellerReturnDecisionType>, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  await sellerDecideReturn(req.scope, req.params.id, sellerId, sellerUserId, req.validatedBody)
  res.json({ return: await sellerReturnDetail(req.scope, sellerId, req.params.id) })
}
