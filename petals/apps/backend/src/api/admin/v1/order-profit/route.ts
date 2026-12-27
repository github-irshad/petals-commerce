import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listOrderProfit, type AdminOrderProfitQueryType } from "../../../../lib/order-profit/view"

/** GET /admin/v1/order-profit: what each order earned or cost us, with totals for the period (#203). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await listOrderProfit(req.scope, req.validatedQuery as AdminOrderProfitQueryType))
}
