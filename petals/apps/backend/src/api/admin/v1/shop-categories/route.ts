import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listShopCategories, shopChannelIds } from "../../../../lib/shop-categories"

/** GET /admin/v1/shop-categories: every top-level category, its live products and whether shoppers see it (#295). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ categories: await listShopCategories(req.scope, await shopChannelIds(req.scope)) })
}
