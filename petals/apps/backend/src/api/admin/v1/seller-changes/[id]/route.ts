import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sellerChangeDetail } from "../../../../../lib/seller-changes"

/** GET /admin/v1/seller-changes/:id: old and new details in full, to check them with the seller (#131). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "no-store")
  res.json({ change: await sellerChangeDetail(req.scope, req.params.id) })
}
