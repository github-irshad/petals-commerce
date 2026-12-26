import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sellerAccountSettings } from "../../../../../lib/seller-changes"
import { getSellerContext } from "../../../../../lib/seller-context"

/** GET /seller/v1/settings/account: business, pickup, bank (last 4), requests being checked, login (#131). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  res.json({ account: await sellerAccountSettings(req.scope, await getSellerContext(req)) })
}
