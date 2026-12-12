import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { getSellerContext } from "../../../../../lib/seller-context"
import { getOnboardingSummary } from "../../../../../lib/seller-onboarding"
import { saveSellerOnboardingStepWorkflow } from "../../../../../workflows/seller-signup"
import type { SellerBusinessStepType } from "../validators"

/** POST /seller/v1/onboarding/business: save this sign-up step (owner only). */
export async function POST(req: AuthenticatedMedusaRequest<SellerBusinessStepType>, res: MedusaResponse) {
  const { sellerId, sellerUserId, role } = await getSellerContext(req, { allowOnboarding: true })
  if (role !== "owner") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Only the account owner can change sign-up details.")
  }
  await saveSellerOnboardingStepWorkflow(req.scope).run({
    input: { seller_id: sellerId, step: "business", data: req.validatedBody } as never,
  })
  res.json({ onboarding: await getOnboardingSummary(req.scope, sellerId, sellerUserId) })
}
