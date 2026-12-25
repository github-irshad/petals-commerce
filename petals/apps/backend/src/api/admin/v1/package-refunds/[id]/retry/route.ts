import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../../../../../modules/order-care"
import type OrderCareModuleService from "../../../../../../modules/order-care/service"
import { issuePackageRefund } from "../../../../../../lib/order-care/refunds"

/** POST /admin/v1/package-refunds/:id/retry (#44): sends a failed online refund again, same idempotency key (never twice). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const care = req.scope.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [row] = /^prfd_[A-Za-z0-9]{1,60}$/.test(req.params.id) ? await care.listPackageRefunds({ id: req.params.id }, { take: 1 }) : []
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Refund not found.")
  if (row.method !== "original" || row.status !== "failed") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only a failed online refund can be sent again.")
  // A person retrying resets the automatic attempt count.
  await care.updatePackageRefunds({ id: row.id, attempts: 0 })
  const out = await issuePackageRefund(req.scope, row.id, { createdBy: req.auth_context.actor_id })
  res.json({ refund: out ? { id: out.id, status: out.status, error: out.error } : null })
}
