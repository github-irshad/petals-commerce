import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../lib/seller-context"
import { getOnboardingSummary } from "../../../../lib/seller-onboarding"
import { rememberSellerDevice } from "../../../../lib/seller-repeat"

/** GET /seller/v1/onboarding: sign-up progress and saved details (masked). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req, { allowOnboarding: true, allowUnverifiedEmail: true })
  const [onboarding] = await Promise.all([getOnboardingSummary(req.scope, sellerId, sellerUserId), rememberSellerDevice(req, sellerId)])
  res.json({ onboarding })
}
