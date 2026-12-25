import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ORDER_CARE_MODULE } from "../../../../modules/order-care"
import type OrderCareModuleService from "../../../../modules/order-care/service"

/** GET /admin/v1/package-refunds?status=&order_id=&limit=&offset= (#44, #45): package refunds, newest first. Never returns the UPI ID itself. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { status, order_id, limit, offset } = req.validatedQuery as { status?: string; order_id?: string; limit: number; offset: number }
  const care = req.scope.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [rows, count] = await care.listAndCountPackageRefunds({ ...(status ? { status } : {}), ...(order_id ? { order_id } : {}) } as never, {
    select: ["id", "order_id", "order_group_id", "kind", "source_id", "method", "amount", "currency_code", "status", "attempts", "error", "upi_last4", "payout_reference", "refunded_at", "created_at", "updated_at"],
    order: { created_at: "DESC", id: "DESC" },
    take: limit,
    skip: offset,
  })
  res.json({ refunds: rows, count, limit, offset })
}
