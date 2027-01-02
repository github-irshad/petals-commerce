import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { listShopCategories } from "../../../../lib/shop-categories"

/** GET /store/v1/shop-categories: every category with a live product, in the admin's order (#295). `in_menu` is false for one switched off in admin: it stays out of the menus, not out of the shop (EC-339). */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const channelIds = req.publishable_key_context?.sales_channel_ids ?? []
  const all = channelIds.length ? await listShopCategories(req.scope, channelIds) : []
  res.json({
    categories: all.filter((c) => c.available && c.product_count > 0).map(({ id, name, handle, label, product_count, live, in_header }) => ({ id, name, handle, label, product_count, in_menu: live, in_header })),
  })
}
