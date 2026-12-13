import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../lib/seller-context"
import { POLICY_MODULE } from "../../../../modules/policy"
import type PolicyModuleService from "../../../../modules/policy/service"
import { SELLER_MODULE } from "../../../../modules/seller"
import type SellerModuleService from "../../../../modules/seller/service"

/** GET /seller/v1/agreement: the seller agreement in force, and what this seller signed (#103). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req, { allowOnboarding: true })
  const policies: PolicyModuleService = req.scope.resolve(POLICY_MODULE)
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const current = await policies.currentVersion("seller_agreement")
  const [signed] = await sellers.listSellerAgreements(
    { seller_id: sellerId },
    { order: { signed_at: "DESC" }, take: 1, select: ["version", "signed_at", "signed_name"] }
  )
  res.json({
    agreement: current
      ? { version: current.version, effective_from: current.effective_from, content: current.content, content_hash: current.content_hash }
      : null,
    signed: signed ? { version: signed.version, signed_at: signed.signed_at, signed_name: signed.signed_name } : null,
    needs_acceptance: !!current && signed?.version !== current.version,
  })
}
