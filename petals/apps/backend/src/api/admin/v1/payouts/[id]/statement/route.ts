import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendCsv } from "../../../../../../lib/payouts/http"
import { payoutStatement } from "../../../../../../lib/payouts/view"

/** GET /admin/v1/payouts/:id/statement: the same statement the seller gets (#121). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  sendCsv(res, await payoutStatement(req.scope, req.params.id))
}
