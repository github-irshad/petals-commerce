import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SELLER_MODULE } from "../../../../../modules/seller"
import type SellerModuleService from "../../../../../modules/seller/service"

/** GET /admin/v1/sellers/:id with its users */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const seller = await sellers.retrieveSeller(req.params.id, { relations: ["users"] })
  res.json({ seller })
}
