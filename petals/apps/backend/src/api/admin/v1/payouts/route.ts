import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { adminPayouts, type AdminPayoutsQueryType } from "../../../../lib/payouts/view"

/** GET /admin/v1/payouts: every seller's payouts, newest first (#121). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await adminPayouts(req.scope, req.validatedQuery as AdminPayoutsQueryType))
}
