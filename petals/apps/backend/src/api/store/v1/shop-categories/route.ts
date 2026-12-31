import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { listShopCategories } from "../../../../lib/shop-categories"

/** GET /store/v1/shop-categories: the categories to show in the shop's menus, in order (#295). */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const channelIds = req.publishable_key_context?.sales_channel_ids ?? []
  const all = channelIds.length ? await listShopCategories(req.scope, channelIds) : []
  res.json({
    categories: all.filter((c) => c.live).map(({ id, name, handle, label, product_count, in_header }) => ({ id, name, handle, label, product_count, in_header })),
  })
}
