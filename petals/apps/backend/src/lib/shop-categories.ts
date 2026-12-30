import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { visibleProductsWhere } from "./store-listing"

/**
 * The shop's category menu (#295): a top-level category shows only while a
 * shopper can see at least one product in it or its sub-categories, and only
 * if the admin hasn't hidden it. Settings live on the category's metadata:
 * `nav_hidden`, `nav_rank` (order) and `nav_label` (short name, #142).
 */

/** The top bar has room for this many; the rest are in the phone menu and the footer. */
const HEADER_LIMIT = 6

export const UpdateShopCategory = z.object({ shown: z.boolean() }).strict()
export type UpdateShopCategoryType = z.infer<typeof UpdateShopCategory>

export type CategoryRow = {
  id: string
  name: string
  handle: string
  is_active: boolean
  is_internal: boolean
  metadata: Record<string, unknown> | null
  product_count: number
}

/** Order, short names and who shows, from rows already in the catalogue's own order. */
export function arrangeCategories(rows: CategoryRow[]) {
  const rank = (r: CategoryRow) => (typeof r.metadata?.nav_rank === "number" ? r.metadata.nav_rank : Infinity)
  let shown = 0
  return [...rows]
    .sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)))
    .map((r) => {
      const label = r.metadata?.nav_label
      const hidden = r.metadata?.nav_hidden === true
      const available = r.is_active && !r.is_internal
      const live = available && !hidden && r.product_count > 0
      return {
        id: r.id,
        name: r.name,
        handle: r.handle,
        label: typeof label === "string" && label.trim() ? label.trim() : r.name,
        product_count: r.product_count,
        available,
        hidden,
        live,
        in_header: live && ++shown <= HEADER_LIMIT,
      }
    })
}

/** Every top-level category with how many products shoppers can see in it. */
export async function listShopCategories(container: MedusaContainer, channelIds: string[]) {
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { where, bind } = await visibleProductsWhere(container, channelIds)
  const { rows } = await knex.raw(
    `with visible as (select p.id from product p where ${where.join(" and ")}),
     counts as (
       select split_part(c.mpath, '.', 1) as root_id, count(distinct v.id)::int as product_count
       from visible v
       join product_category_product pcp on pcp.product_id = v.id
       join product_category c on c.id = pcp.product_category_id
       where c.deleted_at is null and c.is_active and not c.is_internal
       group by 1
     )
     select c.id, c.name, c.handle, c.is_active, c.is_internal, c.metadata, coalesce(n.product_count, 0) as product_count
     from product_category c
     left join counts n on n.root_id = c.id
     where c.deleted_at is null and c.parent_category_id is null
     order by c.rank, c.name`,
    bind
  )
  return arrangeCategories(rows as CategoryRow[])
}

/** The sales channels of our brands' shops. */
export async function shopChannelIds(container: MedusaContainer): Promise<string[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "brand_config", fields: ["sales_channel.id"] })
  return data.flatMap((b) => (b.sales_channel?.id ? [b.sales_channel.id] : []))
}
