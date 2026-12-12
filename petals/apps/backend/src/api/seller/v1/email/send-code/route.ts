import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../lib/seller-context"
import { sendSellerEmailCodeWorkflow } from "../../../../../workflows/seller-email-code"

/** POST /seller/v1/email/send-code: email a 6-digit code to the signed-in user (#201). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerUserId } = await getSellerContext(req, { allowOnboarding: true, allowUnverifiedEmail: true })
  const { result } = await sendSellerEmailCodeWorkflow(req.scope).run({ input: { seller_user_id: sellerUserId } })
  res.json({ sent_to: result.sent_to, expires_at: result.expires_at, resend_after_seconds: 60 })
}
