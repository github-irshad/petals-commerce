import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { visibleProductsWhere } from "../../../../lib/store-listing"
import type { StoreBrandsQueryType } from "../../../../lib/product-brand"

/**
 * GET /store/v1/brands: makers' brands with products a shopper can see in
 * this storefront (optionally in a category and its sub-categories), for
 * the shared "Brand" filter (#204). Sorted by name, at most 200.
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const channelIds = req.publishable_key_context?.sales_channel_ids ?? []
  if (!channelIds.length) return void res.json({ brands: [] })
  const { category_id } = req.validatedQuery as StoreBrandsQueryType
  const { where, bind } = await visibleProductsWhere(req.scope, channelIds, category_id)
  const knex = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { rows } = await knex.raw(
    `select b.name, b.handle, count(*)::int as product_count
     from product p
     join product_product_product_brand_product_brand lb on lb.product_id = p.id and lb.deleted_at is null
     join product_brand b on b.id = lb.product_brand_id and b.deleted_at is null
     where ${where.join(" and ")}
     group by b.name, b.handle
     order by lower(b.name)
     limit 200`,
    bind
  )
  res.json({ brands: rows })
}
