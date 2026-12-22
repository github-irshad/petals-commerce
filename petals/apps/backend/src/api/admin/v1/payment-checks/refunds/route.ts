import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { PAYMENT_CHECK_MODULE } from "../../../../../modules/payment-check"
import type PaymentCheckModuleService from "../../../../../modules/payment-check/service"

/** GET /admin/v1/payment-checks/refunds?status=&limit=&offset=: payments refunded because they had no order (#208), newest first. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { status, limit, offset } = req.validatedQuery as { status?: "pending" | "refunded" | "failed"; limit: number; offset: number }
  const svc: PaymentCheckModuleService = req.scope.resolve(PAYMENT_CHECK_MODULE)
  const [rows, count] = await svc.listAndCountOrphanPaymentRefunds(status ? { status } : {}, {
    select: ["id", "provider", "provider_payment_id", "provider_order_id", "cart_id", "amount", "currency", "reason", "status", "provider_refund_id", "error", "attempts", "created_at", "updated_at"],
    order: { created_at: "DESC", id: "DESC" },
    take: limit,
    skip: offset,
  })
  res.json({ refunds: rows, count, limit, offset })
}
