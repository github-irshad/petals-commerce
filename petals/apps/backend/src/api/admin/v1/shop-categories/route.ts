import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { listShopCategories, shopChannelIds } from "../../../../lib/shop-categories"

/** GET /admin/v1/shop-categories: every main category and its sub-categories, their live products and whether shoppers see them (#295, EC-334). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ categories: await listShopCategories(req.scope, await shopChannelIds(req.scope)) })
}
