import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listRefusals, type ListRefusalChargesType } from "../../../../lib/order-care/refusals"

/** GET /admin/v1/refusal-charges?status=&limit=&offset= (#271): what refused cash on delivery packages cost, newest first. */
export async function GET(req: AuthenticatedMedusaRequest<unknown, ListRefusalChargesType>, res: MedusaResponse) {
  res.json(await listRefusals(req.scope, req.validatedQuery as ListRefusalChargesType))
}
