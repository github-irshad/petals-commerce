import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SELLER_MODULE } from "../../../../modules/seller"
import type SellerModuleService from "../../../../modules/seller/service"
import { getSellerContext } from "../../../../lib/seller-context"

/** GET /seller/v1/me: the signed-in seller user and their seller. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req, { allowOnboarding: true, allowUnverifiedEmail: true })
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const [user, seller] = await Promise.all([
    sellers.retrieveSellerUser(sellerUserId, { select: ["id", "email", "name", "role", "status"] }),
    sellers.retrieveSeller(sellerId, {
      select: ["id", "handle", "display_name", "legal_name", "city", "state", "status"],
    }),
  ])
  res.json({ seller_user: user, seller })
}
