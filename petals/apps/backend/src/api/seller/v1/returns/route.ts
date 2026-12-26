import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listSellerReturns, type SellerReturnsQueryType } from "../../../../lib/order-care/seller-returns"
import { getSellerContext } from "../../../../lib/seller-context"

/** GET /seller/v1/returns: the signed-in seller's returns, one tab at a time (#127). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  res.setHeader("Cache-Control", "private, no-store")
  res.json(await listSellerReturns(req.scope, sellerId, req.validatedQuery as unknown as SellerReturnsQueryType))
}
