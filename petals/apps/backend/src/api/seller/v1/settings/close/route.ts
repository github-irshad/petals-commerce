import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { confirmSellerPassword, sellerAccountSettings, type SellerCloseAccountType } from "../../../../../lib/seller-changes"
import { requestSellerChangeWorkflow } from "../../../../../workflows/seller-change"
import { ownerContext } from "../owner"

/** POST /seller/v1/settings/close: ask to close the account; refused while orders, returns or refunds are open (#131). */
export async function POST(req: AuthenticatedMedusaRequest<SellerCloseAccountType>, res: MedusaResponse) {
  const me = await ownerContext(req)
  await confirmSellerPassword(req, req.validatedBody.current_password)
  await requestSellerChangeWorkflow(req.scope).run({ input: { kind: "close", seller_id: me.sellerId, seller_user_id: me.sellerUserId, data: { reason: req.validatedBody.reason } } })
  res.json({ account: await sellerAccountSettings(req.scope, me) })
}
