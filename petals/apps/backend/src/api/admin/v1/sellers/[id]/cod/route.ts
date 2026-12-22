import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SELLER_MODULE } from "../../../../../../modules/seller"
import type SellerModuleService from "../../../../../../modules/seller/service"
import { parseSellerId } from "../../validators"

/** POST /admin/v1/sellers/:id/cod { cod_allowed }: cash on delivery for all of this seller's products (#89). */
export async function POST(req: AuthenticatedMedusaRequest<{ cod_allowed: boolean }>, res: MedusaResponse) {
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const id = parseSellerId(req.params.id)
  await sellers.retrieveSeller(id, { select: ["id"] })
  await sellers.updateSellers({ id, cod_allowed: req.validatedBody.cod_allowed })
  const seller = await sellers.retrieveSeller(id, { select: ["id", "display_name", "handle", "status", "cod_allowed"] })
  res.json({ seller })
}
