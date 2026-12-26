import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../lib/seller-context"
import { listSellerOrders, type SellerOrdersQueryType } from "../../../../lib/seller-orders"

/** GET /seller/v1/orders: the signed-in seller's order queue, one tab at a time (#113). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  res.json(await listSellerOrders(req.scope, sellerId, req.validatedQuery as SellerOrdersQueryType))
}
