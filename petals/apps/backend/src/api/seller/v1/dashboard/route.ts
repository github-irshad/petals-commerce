import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../lib/seller-context"
import { getSellerDashboard } from "../../../../lib/seller-dashboard"
import { rememberSellerDevice } from "../../../../lib/seller-repeat"

/** GET /seller/v1/dashboard: Seller Centre home for the signed-in, approved seller (#107). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  const [dashboard] = await Promise.all([getSellerDashboard(req.scope, sellerId), rememberSellerDevice(req, sellerId)])
  res.json({ dashboard })
}
