import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../lib/seller-context"
import { getSellerDashboard } from "../../../../lib/seller-dashboard"

/** GET /seller/v1/dashboard: Seller Centre home for the signed-in, approved seller (#107). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  res.json({ dashboard: await getSellerDashboard(req.scope, sellerId) })
}
