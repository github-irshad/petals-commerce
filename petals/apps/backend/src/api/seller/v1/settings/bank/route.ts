import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { confirmSellerPassword, sellerAccountSettings } from "../../../../../lib/seller-changes"
import { requestSellerChangeWorkflow } from "../../../../../workflows/seller-change"
import type { SellerBankChangeType } from "../../onboarding/validators"
import { ownerContext } from "../owner"

/** POST /seller/v1/settings/bank: ask to change the payout account. Holds payouts 24 hours and tells the owner by email (#131). */
export async function POST(req: AuthenticatedMedusaRequest<SellerBankChangeType>, res: MedusaResponse) {
  const me = await ownerContext(req)
  const { current_password, account_holder, account_number, ifsc } = req.validatedBody
  await confirmSellerPassword(req, current_password)
  await requestSellerChangeWorkflow(req.scope).run({ input: { kind: "bank", seller_id: me.sellerId, seller_user_id: me.sellerUserId, data: { account_holder, account_number, ifsc } } })
  res.json({ account: await sellerAccountSettings(req.scope, me) })
}
