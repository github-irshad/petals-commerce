import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../lib/seller-context"
import { sellerPerformance } from "../../../../lib/seller-health"

/** GET /seller/v1/performance: the signed-in seller's numbers against their targets, and every step taken with its reason (#129). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, role } = await getSellerContext(req)
  res.json({ performance: { ...(await sellerPerformance(req.scope, sellerId)), can_edit: role === "owner" } })
}
