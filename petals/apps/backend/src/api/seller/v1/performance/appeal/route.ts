import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sellerPerformance } from "../../../../../lib/seller-health"
import type { SellerAppealType } from "../../../../../lib/seller-health/rules"
import { appealSellerActionWorkflow } from "../../../../../workflows/seller-health"
import { ownerContext } from "../../settings/owner"

/** POST /seller/v1/performance/appeal: ask our team to look at a step again, once per step (#129). */
export async function POST(req: AuthenticatedMedusaRequest<SellerAppealType>, res: MedusaResponse) {
  const { sellerId } = await ownerContext(req)
  await appealSellerActionWorkflow(req.scope).run({ input: { seller_id: sellerId, ...req.validatedBody } })
  res.json({ performance: { ...(await sellerPerformance(req.scope, sellerId)), can_edit: true } })
}
