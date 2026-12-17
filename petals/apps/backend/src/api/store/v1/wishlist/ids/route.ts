import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { wishlistIds } from "../../../../../lib/wishlist"

/** GET /store/v1/wishlist/ids (#86): saved product ids, for the hearts on product cards. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ product_ids: await wishlistIds(req.scope, req.auth_context.actor_id) })
}
