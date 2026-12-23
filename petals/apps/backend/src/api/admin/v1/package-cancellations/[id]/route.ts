import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../../../../modules/order-care"
import type OrderCareModuleService from "../../../../../modules/order-care/service"
import { rejectCancellation } from "../../../../../lib/order-care/cancel"
import { cancelPackageWorkflow } from "../../../../../workflows/cancel-package"

type Body = { decision: "approve" | "reject"; note?: string }

/**
 * POST /admin/v1/package-cancellations/:id (#44): the team decides a
 * shopper's request to cancel a packed package. Approve only if the courier
 * hasn't picked it up (a shipped package is refused); reject with a note the
 * shopper sees.
 */
export async function POST(req: AuthenticatedMedusaRequest<Body>, res: MedusaResponse) {
  const care = req.scope.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [row] = /^pcan_[A-Za-z0-9]{1,60}$/.test(req.params.id) ? await care.listPackageCancellations({ id: req.params.id }, { take: 1 }) : []
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Cancellation request not found.")
  const { decision, note } = req.validatedBody as Body
  const userId = req.auth_context.actor_id
  if (decision === "reject") return res.json({ cancellation: await rejectCancellation(req.scope, row.id, userId, note!) })
  if (row.status !== "requested") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This request has already been decided.")
  const { result } = await cancelPackageWorkflow(req.scope).run({ input: { order_id: row.order_id, by: "admin", actor_id: userId, reason: row.reason, note: row.note, request_id: row.id } })
  res.json({ cancellation_id: result.cancellation_id, refund: result.refund })
}
