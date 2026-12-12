import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { getOnboardingSummary } from "../../../../../../lib/seller-onboarding"
import { saveSellerDocumentProfileWorkflow } from "../../../../../../workflows/seller-documents"
import type { SellerDocumentProfileType } from "../../validators"

/** POST /seller/v1/onboarding/documents/profile: what you sell + grievance contact (step 4). */
export async function POST(req: AuthenticatedMedusaRequest<SellerDocumentProfileType>, res: MedusaResponse) {
  const { sellerId, sellerUserId, role } = await getSellerContext(req, { allowOnboarding: true })
  if (role !== "owner") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Only the account owner can change sign-up details.")
  }
  await saveSellerDocumentProfileWorkflow(req.scope).run({ input: { seller_id: sellerId, ...req.validatedBody } })
  res.json({ onboarding: await getOnboardingSummary(req.scope, sellerId, sellerUserId) })
}
