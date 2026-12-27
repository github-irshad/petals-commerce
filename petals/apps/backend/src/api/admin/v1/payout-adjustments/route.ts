import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { addAdjustment, type AdminPayoutAdjustmentType } from "../../../../lib/payouts/view"

/** POST /admin/v1/payout-adjustments: a correction on a seller's ledger, with a reason they see (#121). */
export async function POST(req: AuthenticatedMedusaRequest<AdminPayoutAdjustmentType>, res: MedusaResponse) {
  res.status(201).json({ adjustment: await addAdjustment(req.scope, req.validatedBody, req.auth_context.actor_id) })
}
