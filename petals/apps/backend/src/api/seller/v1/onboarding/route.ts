import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../lib/seller-context"
import { getOnboardingSummary } from "../../../../lib/seller-onboarding"

/** GET /seller/v1/onboarding: sign-up progress and saved details (masked). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req, { allowOnboarding: true })
  res.json({ onboarding: await getOnboardingSummary(req.scope, sellerId) })
}
