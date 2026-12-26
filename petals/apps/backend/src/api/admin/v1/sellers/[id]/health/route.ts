import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sellerPerformance } from "../../../../../../lib/seller-health"
import { SELLER_MODULE } from "../../../../../../modules/seller"
import type SellerModuleService from "../../../../../../modules/seller/service"
import { parseSellerId } from "../../validators"

/** GET /admin/v1/sellers/:id/health: one seller's numbers and every step taken (#129). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const seller = await sellers.retrieveSeller(parseSellerId(req.params.id), { select: ["id", "display_name", "status"] })
  res.json({ seller: { id: seller.id, display_name: seller.display_name, status: seller.status }, performance: await sellerPerformance(req.scope, seller.id) })
}
