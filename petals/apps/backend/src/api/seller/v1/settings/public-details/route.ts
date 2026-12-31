import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sellerAccountSettings } from "../../../../../lib/seller-changes"
import type { SellerPublicDetailsType } from "../../../../../lib/seller-public"
import { changePublicDetailsWorkflow } from "../../../../../workflows/seller-change"
import { ownerContext } from "../owner"

/** POST /seller/v1/settings/public-details: customer care contact, website and MSME number, shown to shoppers at once (#281); the old ones are kept (EC-305). */
export async function POST(req: AuthenticatedMedusaRequest<SellerPublicDetailsType>, res: MedusaResponse) {
  const me = await ownerContext(req)
  await changePublicDetailsWorkflow(req.scope).run({ input: { seller_id: me.sellerId, seller_user_id: me.sellerUserId, details: req.validatedBody } })
  res.json({ account: await sellerAccountSettings(req.scope, me) })
}
