import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sellerAccountSettings, type SellerBusinessChangeType } from "../../../../../lib/seller-changes"
import { requestSellerChangeWorkflow } from "../../../../../workflows/seller-change"
import { ownerContext } from "../owner"

/** POST /seller/v1/settings/business: ask to change business details; our team checks them first (#131). */
export async function POST(req: AuthenticatedMedusaRequest<SellerBusinessChangeType>, res: MedusaResponse) {
  const me = await ownerContext(req)
  await requestSellerChangeWorkflow(req.scope).run({ input: { kind: "business", seller_id: me.sellerId, seller_user_id: me.sellerUserId, data: req.validatedBody } })
  res.json({ account: await sellerAccountSettings(req.scope, me) })
}
