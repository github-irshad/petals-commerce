import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listSellerHealth } from "../../../../lib/seller-health"
import type { AdminSellerHealthQueryType } from "../../../../lib/seller-health/rules"

/** GET /admin/v1/seller-health: sellers with a step active, appeals waiting, or everyone (#129). */
export async function GET(req: AuthenticatedMedusaRequest<unknown, AdminSellerHealthQueryType>, res: MedusaResponse) {
  res.json(await listSellerHealth(req.scope, req.validatedQuery as AdminSellerHealthQueryType))
}
