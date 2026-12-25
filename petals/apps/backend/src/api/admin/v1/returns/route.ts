import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ORDER_CARE_MODULE } from "../../../../modules/order-care"
import type OrderCareModuleService from "../../../../modules/order-care/service"
import { RETURN_LABEL, type ReturnStatus } from "../../../../lib/order-care/returns"

/** GET /admin/v1/returns?status=&risk=&order_id=&limit=&offset= (#45): returns, newest first, with the risk flag and its reasons. No UPI ID or address. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { status, risk, order_id, limit, offset } = req.validatedQuery as { status?: string; risk?: string; order_id?: string; limit: number; offset: number }
  const care = req.scope.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [rows, count] = await care.listAndCountReturnRequests({ ...(status ? { status } : {}), ...(risk ? { risk_level: risk } : {}), ...(order_id ? { order_id } : {}) } as never, {
    select: ["id", "order_id", "order_group_id", "customer_id", "seller_id", "status", "refund_method", "risk_level", "risk_reasons", "created_at", "updated_at"],
    relations: ["items"],
    order: { created_at: "DESC", id: "DESC" },
    take: limit,
    skip: offset,
  })
  res.json({
    returns: rows.map((r) => ({ ...r, label: RETURN_LABEL[r.status as ReturnStatus], item_count: (r.items ?? []).reduce((a, i) => a + Number(i.quantity), 0), items: undefined })),
    count,
    limit,
    offset,
  })
}
