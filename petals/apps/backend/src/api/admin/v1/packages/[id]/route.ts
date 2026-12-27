import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../../../../modules/order-care"
import type OrderCareModuleService from "../../../../../modules/order-care/service"
import { loadPackage } from "../../../../../lib/order-care/package"
import { CANCEL_REASON_LABEL } from "../../../../../lib/order-care/cancel"

/**
 * GET /admin/v1/packages/:id (#44): one package (seller order) for the
 * order page panel: its status, share of the payment, cancellations and
 * refunds, and whether the team can cancel it now. An archived checkout
 * record or an ungrouped order is a 404.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const pkg = /^order_[A-Za-z0-9]{1,60}$/.test(req.params.id) ? await loadPackage(req.scope, req.params.id) : null
  if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not a package of a grouped order.")
  const care = req.scope.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [cancellations, refunds] = await Promise.all([
    care.listPackageCancellations({ order_id: pkg.order_id }, { order: { created_at: "DESC" } }),
    care.listPackageRefunds({ order_id: pkg.order_id }, { select: ["id", "kind", "source_id", "method", "amount", "currency_code", "status", "attempts", "error", "upi_last4", "payout_reference", "refunded_at", "created_at", "breakdown"], order: { created_at: "DESC" } }),
  ])
  const open = cancellations.some((c) => c.status === "cancelled")
  const cancellable = !open && (pkg.status === "placed" || pkg.status === "accepted" || (pkg.status === "packed" && pkg.fulfillments.every((f) => !f.shipped_at)))
  res.json({
    package: {
      order_id: pkg.order_id,
      group_id: pkg.group_id,
      checkout_order_id: pkg.checkout_order_id,
      status: pkg.status,
      cod: pkg.cod,
      allocation: pkg.allocation,
      currency_code: pkg.currency_code,
      cancellable,
      cancellations: cancellations.map((c) => ({ ...c, reason_label: CANCEL_REASON_LABEL[c.reason] ?? c.reason })),
      refunds,
    },
  })
}
