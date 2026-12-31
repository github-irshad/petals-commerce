import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sellerAccountSettings } from "../../../../../lib/seller-changes"
import type { SellerPublicDetailsType } from "../../../../../lib/seller-public"
import { SELLER_MODULE } from "../../../../../modules/seller"
import type SellerModuleService from "../../../../../modules/seller/service"
import { ownerContext } from "../owner"

/** POST /seller/v1/settings/public-details: customer care contact, website and MSME number, shown to shoppers at once (#281). */
export async function POST(req: AuthenticatedMedusaRequest<SellerPublicDetailsType>, res: MedusaResponse) {
  const me = await ownerContext(req)
  const { contact, website, msme_number } = req.validatedBody
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  await sellers.updateSellers({ id: me.sellerId, grievance_contact: contact, website, msme_number })
  res.json({ account: await sellerAccountSettings(req.scope, me) })
}
