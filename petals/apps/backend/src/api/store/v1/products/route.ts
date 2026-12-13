import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { listStoreProducts, type StoreListingQueryType } from "../../../../lib/store-listing"

/**
 * GET /store/v1/products: product cards for category pages and search
 * (#32). Filters: category_id (with its children), q, min_price, max_price,
 * mikes_pick, on_sale, attr[code]=value (the category's own filters, from
 * GET /store/v1/product-categories/:id/filters). Sort: featured (Mike's
 * picks first), newest, price_asc, price_desc. 24 per page, at most 48.
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const channelIds = req.publishable_key_context?.sales_channel_ids ?? []
  res.json(await listStoreProducts(req.scope, channelIds, req.validatedQuery as StoreListingQueryType))
}
