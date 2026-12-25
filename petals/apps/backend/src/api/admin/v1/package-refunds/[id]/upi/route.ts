import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../../../../../modules/order-care"
import type OrderCareModuleService from "../../../../../../modules/order-care/service"
import { decrypt } from "../../../../../../lib/sensitive-data"

/**
 * GET /admin/v1/package-refunds/:id/upi (#45): the full UPI ID, for ops to
 * pay a COD return's refund. Only while the payout is pending; every view is
 * logged (who, which refund; never the ID itself).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const care = req.scope.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [r] = /^prfd_[A-Za-z0-9]{1,60}$/.test(req.params.id) ? await care.listPackageRefunds({ id: req.params.id }, { take: 1 }) : []
  if (!r) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Refund not found.")
  if (r.status !== "pending_payout" || !r.upi_encrypted) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The UPI ID is shown only while the payout is waiting.")
  req.scope.resolve(ContainerRegistrationKeys.LOGGER).info(`UPI ID for refund ${r.id} viewed by admin user ${req.auth_context.actor_id}.`)
  res.setHeader("cache-control", "private, no-store")
  res.json({ upi_id: decrypt(r.upi_encrypted) })
}
