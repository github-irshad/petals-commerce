import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { markPayoutPaid } from "../../../../../../lib/order-care/refunds"

/** POST /admin/v1/package-refunds/:id/paid (#45): ops paid a COD return's refund to the shopper's UPI ID; records the payout reference. */
export async function POST(req: AuthenticatedMedusaRequest<{ reference: string }>, res: MedusaResponse) {
  if (!/^prfd_[A-Za-z0-9]{1,60}$/.test(req.params.id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Refund not found.")
  res.json({ refund: await markPayoutPaid(req.scope, req.params.id, (req.validatedBody as { reference: string }).reference) })
}
