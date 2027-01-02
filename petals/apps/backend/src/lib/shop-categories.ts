import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { visibleProductsWhere } from "./store-listing"

/**
 * The shop's category menu (#295, EC-334): main categories such as Women,
 * each with its sub-categories. One shows only while a shopper can see at
 * least one product in it or below it, and only if the admin hasn't hidden
 * it. Settings live on the category's metadata: `nav_hidden`, and `nav_rank`
 * for the order of the main ones.
 */

/** The top bar never gets more than this many, and the shop shows only those that fit (EC-342); the rest are in the phone menu and the footer. */
const HEADER_LIMIT = 6

export const UpdateShopCategory = z.object({ shown: z.boolean() }).strict()
export type UpdateShopCategoryType = z.infer<typeof UpdateShopCategory>

export type CategoryRow = {
  id: string
  name: string
  handle: string
  parent_id: string | null
  is_active: boolean
  is_internal: boolean
  metadata: Record<string, unknown> | null
  product_count: number
}

const navRank = (c: { metadata: Record<string, unknown> | null }) => (typeof c.metadata?.nav_rank === "number" ? c.metadata.nav_rank : Infinity)
const byNavRank = (a: { metadata: Record<string, unknown> | null }, b: { metadata: Record<string, unknown> | null }) => (navRank(a) === navRank(b) ? 0 : navRank(a) - navRank(b))

/** Main categories with their sub-categories, and who shows, from rows already in the catalogue's own order. */
export function arrangeCategories(rows: CategoryRow[]) {
  let shown = 0
  const view = (r: CategoryRow, parentAvailable = true) => ({
    id: r.id,
    name: r.name,
    handle: r.handle,
    product_count: r.product_count,
    available: parentAvailable && r.is_active && !r.is_internal,
    hidden: r.metadata?.nav_hidden === true,
  })
  return rows
    .filter((r) => !r.parent_id)
    .sort(byNavRank)
    .map((r) => {
      const main = view(r)
      const subs = rows.filter((s) => s.parent_id === r.id).map((s) => view(s, main.available))
      const filled = subs.filter((s) => s.available && s.product_count > 0)
      // With every filled sub-category hidden, there is nothing to open under it.
      const live = main.available && !main.hidden && main.product_count > 0 && (!filled.length || filled.some((s) => !s.hidden))
      return {
        ...main,
        live,
        in_header: live && ++shown <= HEADER_LIMIT,
        children: subs.map((s) => ({ ...s, live: live && s.available && !s.hidden && s.product_count > 0 })),
      }
    })
}

/** Every main category and its sub-categories, with how many products shoppers can see in each (deeper levels count with their sub-category). */
export async function listShopCategories(container: MedusaContainer, channelIds: string[]) {
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { where, bind } = await visibleProductsWhere(container, channelIds)
  const { rows } = await knex.raw(
    `with visible as (select p.id from product p where ${where.join(" and ")}),
     placed as (
       select v.id, string_to_array(c.mpath, '.') as path
       from visible v
       join product_category_product pcp on pcp.product_id = v.id
       join product_category c on c.id = pcp.product_category_id
       where c.deleted_at is null and c.is_active and not c.is_internal
     ),
     counts as (
       select u.category_id, count(distinct placed.id)::int as product_count
       from placed cross join lateral unnest(path[1:2]) as u(category_id)
       group by 1
     )
     select c.id, c.name, c.handle, c.parent_category_id as parent_id, c.is_active, c.is_internal, c.metadata, coalesce(n.product_count, 0) as product_count
     from product_category c
     left join product_category parent on parent.id = c.parent_category_id
     left join counts n on n.category_id = c.id
     where c.deleted_at is null and parent.parent_category_id is null
     order by c.rank, c.name`,
    bind
  )
  return arrangeCategories(rows as CategoryRow[])
}

export type CategoryNode = { id: string; name: string; handle: string; parent_category_id: string | null; rank: number; metadata: Record<string, unknown> | null }

/** All categories in the menu's order, each sub-category right after its parent, with a name that says where it is: "Women: Bags". */
export function inMenuOrder(nodes: CategoryNode[]): (CategoryNode & { label: string })[] {
  const below = (parent: string | null, main?: string): (CategoryNode & { label: string })[] =>
    nodes
      .filter((n) => n.parent_category_id === parent)
      .sort((a, b) => (parent ? 0 : byNavRank(a, b)) || a.rank - b.rank || a.name.localeCompare(b.name))
      .flatMap((n) => [{ ...n, label: main ? `${main}: ${n.name}` : n.name }, ...below(n.id, main ?? n.name)])
  return below(null)
}

/** The sales channels of our brands' shops. */
export async function shopChannelIds(container: MedusaContainer): Promise<string[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "brand_config", fields: ["sales_channel.id"] })
  return data.flatMap((b) => (b.sales_channel?.id ? [b.sales_channel.id] : []))
}
