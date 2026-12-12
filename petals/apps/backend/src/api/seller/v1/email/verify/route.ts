import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../lib/seller-context"
import { verifySellerEmailCodeWorkflow } from "../../../../../workflows/seller-email-code"
import type { SellerEmailVerifyType } from "../../validators"

/** POST /seller/v1/email/verify: check the code; on success the email is confirmed (#201). */
export async function POST(req: AuthenticatedMedusaRequest<SellerEmailVerifyType>, res: MedusaResponse) {
  const { sellerUserId } = await getSellerContext(req, { allowOnboarding: true, allowUnverifiedEmail: true })
  await verifySellerEmailCodeWorkflow(req.scope).run({ input: { seller_user_id: sellerUserId, code: req.validatedBody.code } })
  res.json({ email_verified: true })
}
