import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { healthRules } from "../../../../lib/seller-health"
import type { HealthRules } from "../../../../lib/seller-health/rules"
import { SELLER_HEALTH_MODULE } from "../../../../modules/seller-health"
import type SellerHealthModuleService from "../../../../modules/seller-health/service"

/** GET /admin/v1/seller-standards: the targets sellers must keep and how long each step lasts (#129). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ rules: await healthRules(req.scope) })
}

/** POST /admin/v1/seller-standards: new targets, used from the next daily check. The old ones are kept as history. */
export async function POST(req: AuthenticatedMedusaRequest<HealthRules>, res: MedusaResponse) {
  const health: SellerHealthModuleService = req.scope.resolve(SELLER_HEALTH_MODULE)
  await health.createSellerStandards({ rules: req.validatedBody as never, created_by: req.auth_context.actor_id })
  res.json({ rules: await healthRules(req.scope) })
}
