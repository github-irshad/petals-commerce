import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ORDER_CARE_MODULE } from "../../../../modules/order-care"
import type OrderCareModuleService from "../../../../modules/order-care/service"
import { CANCEL_REASON_LABEL } from "../../../../lib/order-care/cancel"

/** GET /admin/v1/package-cancellations?status=&order_id=&limit=&offset= (#44): newest first; `requested` is the team's queue. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { status, order_id, limit, offset } = req.validatedQuery as { status?: "requested" | "cancelled" | "rejected"; order_id?: string; limit: number; offset: number }
  const care = req.scope.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [rows, count] = await care.listAndCountPackageCancellations({ ...(status ? { status } : {}), ...(order_id ? { order_id } : {}) }, { order: { created_at: "DESC", id: "DESC" }, take: limit, skip: offset })
  res.json({ cancellations: rows.map((c) => ({ ...c, reason_label: CANCEL_REASON_LABEL[c.reason] ?? c.reason })), count, limit, offset })
}
