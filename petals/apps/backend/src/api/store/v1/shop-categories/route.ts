import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { listShopCategories } from "../../../../lib/shop-categories"

type Shown = { available: boolean; product_count: number }
const hasProducts = (c: Shown) => c.available && c.product_count > 0

/** GET /store/v1/shop-categories: every main category with a live product and its sub-categories, in the admin's order (#295, EC-334). `in_menu` is false for one switched off in admin: it stays out of the menus, not out of the shop (EC-339). `shared` ones (Bags) come last and are also listed under Women and Men, there with the `suitable_for` to filter by (EC-343). */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const channelIds = req.publishable_key_context?.sales_channel_ids ?? []
  const all = channelIds.length ? await listShopCategories(req.scope, channelIds) : []
  res.json({
    categories: all.filter(hasProducts).map(({ id, name, handle, product_count, live, in_header, shared, children }) => ({
      id, name, handle, product_count, in_menu: live, in_header, shared,
      children: children.filter(hasProducts).map((c) => ({ id: c.id, name: c.name, handle: c.handle, product_count: c.product_count, in_menu: c.live, suitable_for: c.suitable_for })),
    })),
  })
}
