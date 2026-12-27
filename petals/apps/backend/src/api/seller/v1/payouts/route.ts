import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sellerPayouts, type SellerPayoutsQueryType } from "../../../../lib/payouts/view"
import { getSellerContext } from "../../../../lib/seller-context"

/** GET /seller/v1/payouts: the seller's next payout, what is on hold, and past payouts (#121). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  res.setHeader("Cache-Control", "private, no-store")
  res.json(await sellerPayouts(req.scope, sellerId, req.validatedQuery as SellerPayoutsQueryType))
}
