import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sendCsv } from "../../../../../../lib/payouts/http"
import { payoutStatement } from "../../../../../../lib/payouts/view"
import { getSellerContext } from "../../../../../../lib/seller-context"

/** GET /seller/v1/payouts/:id/statement: one of the seller's own payouts, order by order, as CSV (#121). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  sendCsv(res, await payoutStatement(req.scope, req.params.id, sellerId))
}
