import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { clientIp } from "../../../../../lib/rate-limit"
import { getSellerContext } from "../../../../../lib/seller-context"
import { getOnboardingSummary } from "../../../../../lib/seller-onboarding"
import { acceptSellerAgreementWorkflow } from "../../../../../workflows/seller-agreement"
import type { SellerAcceptAgreementType } from "../../validators"

/**
 * POST /seller/v1/agreement/accept: sign the agreement in force (owner only).
 * During sign-up this also sends the application for review (#103).
 */
export async function POST(req: AuthenticatedMedusaRequest<SellerAcceptAgreementType>, res: MedusaResponse) {
  const { sellerId, sellerUserId, role } = await getSellerContext(req, { allowOnboarding: true })
  const { result } = await acceptSellerAgreementWorkflow(req.scope).run({
    input: {
      seller_id: sellerId,
      seller_user_id: sellerUserId,
      role,
      version: req.validatedBody.version,
      signed_name: req.validatedBody.signed_name,
      ip: clientIp(req),
      user_agent: req.get("user-agent") ?? null,
    },
  })
  res.json({ accepted: result.version, submitted: result.submitted, onboarding: await getOnboardingSummary(req.scope, sellerId, sellerUserId) })
}
