import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { returnRisk, RISK_RULES } from "../../../../../../lib/order-care/risk"

/** GET /admin/v1/customers/:id/return-risk (#45): the shopper's return-abuse level, its reasons and signals, and the rules used. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  if (!/^cus_[A-Za-z0-9]{1,60}$/.test(req.params.id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Customer not found.")
  res.json({ risk: await returnRisk(req.scope, req.params.id), rules: RISK_RULES })
}
