import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { noteChange } from "../../../../../../lib/audit/change"
import { SELLER_MODULE } from "../../../../../../modules/seller"
import type SellerModuleService from "../../../../../../modules/seller/service"
import { parseSellerId } from "../../validators"

/** POST /admin/v1/sellers/:id/cod { cod_allowed }: cash on delivery for all of this seller's products (#89). */
export async function POST(req: AuthenticatedMedusaRequest<{ cod_allowed: boolean }>, res: MedusaResponse) {
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const id = parseSellerId(req.params.id)
  const before = await sellers.retrieveSeller(id, { select: ["id", "cod_allowed"] })
  await sellers.updateSellers({ id, cod_allowed: req.validatedBody.cod_allowed })
  const seller = await sellers.retrieveSeller(id, { select: ["id", "display_name", "handle", "status", "cod_allowed"] })
  noteChange(req, { cod_allowed: before.cod_allowed }, { cod_allowed: seller.cod_allowed })
  res.json({ seller })
}
