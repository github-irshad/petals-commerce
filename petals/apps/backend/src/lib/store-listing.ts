import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { getAttributeSetForCategory } from "./attributes"
import { NOT_SELLING } from "./dispatch"
import { matches, searchTerms } from "./store-search"
import { audienceOf, suitsSql } from "./suitable-for"
import { isoDate, todayInIndia } from "./delivery/dates"

/**
 * Product listing for the shop (board #32): category (with its children),
 * search, shared filters (price, Mike's pick, on sale), the category's own
 * filters (size, type…, from its attribute set) and sorting, paginated.
 *
 * One parameterised SQL query returns the page and the total, with each
 * card's price: the lowest price across variants, counting active public
 * sale price lists (#31). The old price next to it comes from the price
 * history (#280), never from the regular price. Never string-built SQL; every value is a binding.
 */
const value = z.string().trim().min(1).max(60)
export const StoreListingQuery = z
  .object({
    category_id: z.string().startsWith("pcat_").max(60).optional(),
    q: z.string().trim().min(2).max(80).optional(),
    min_price: z.coerce.number().int().min(0).max(10_000_000).optional(),
    max_price: z.coerce.number().int().min(0).max(10_000_000).optional(),
    mikes_pick: z.enum(["true"]).optional(),
    // brand=fabindia&brand=raw-mango (handles from GET /store/v1/brands)
    brand: z.union([z.string().regex(/^[a-z0-9-]{1,80}$/), z.array(z.string().regex(/^[a-z0-9-]{1,80}$/)).max(20)]).optional(),
    on_sale: z.enum(["true"]).optional(),
    // attr[size]=S&attr[size]=M → only with a category; codes from its attribute set
    attr: z
      .record(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), z.union([value, z.array(value).max(20)]))
      .refine((r) => Object.keys(r).length <= 8, "Too many filters.")
      .optional(),
    sort: z.enum(["featured", "newest", "price_asc", "price_desc"]).default("featured"),
    limit: z.coerce.number().int().min(1).max(48).default(24),
    offset: z.coerce.number().int().min(0).max(10_000).default(0),
  })
  .strict()
export type StoreListingQueryType = z.infer<typeof StoreListingQuery>

export type ProductCard = {
  id: string
  handle: string
  title: string
  thumbnail: string | null
  // The maker's brand (#204), when the product has one
  brand: string | null
  // The product's category name, for the card's caps line (#152)
  category: string | null
  // "Why Mike picked it" (#84), when he wrote one
  why_picked: string | null
  // The second photo, shown on hover (#152)
  hover_image: string | null
  is_mikes_pick: boolean
  // ₹, the lowest current price across variants (sale price when on sale)
  price: number | null
  // ₹, only on sale: the lowest price in the 30 days before the sale began, when higher than `price` (#280)
  original_price: number | null
}

/**
 * Shoppers are told what decides this order, most important reason first
 * (E-Commerce Rules 5(3)(f), EC-284). When you change it, change the page too:
 * storefront/src/app/[countryCode]/(main)/how-products-are-ordered/page.tsx.
 */
const ORDER: Record<StoreListingQueryType["sort"], string> = {
  // In a search, products with the words in their name come before those that only mention them (EC-337).
  featured: "v.in_name desc, v.is_mikes_pick desc, v.created_at desc, v.id",
  newest: "v.created_at desc, v.id",
  price_asc: "v.effective asc nulls last, v.id",
  price_desc: "v.effective desc nulls last, v.id",
}

/**
 * WHERE clauses (alias p = product) for products a shopper can see: published,
 * not deleted, not from a seller on vacation today (#116) or paused (#129), in the key's sales channels and, optionally, in a category or
 * any of its sub-categories; Women also has the bags, shoes and accessories that suit women (EC-343). Shared by the listing and the brand list.
 */
export async function visibleProductsWhere(container: MedusaContainer, channelIds: string[], categoryId?: string) {
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const where: string[] = [
    "p.deleted_at is null",
    "p.status = 'published'",
    "exists (select 1 from product_sales_channel psc where psc.product_id = p.id and psc.deleted_at is null and psc.sales_channel_id = any(?))",
    `not exists (select 1 from seller_seller_product_product sp join seller s on s.id = sp.seller_id and s.deleted_at is null
      where sp.product_id = p.id and sp.deleted_at is null and (s.status = any(?) or (s.vacation_from <= ? and s.vacation_until > ?)))`,
  ]
  const today = isoDate(todayInIndia())
  const bind: any[] = [channelIds, NOT_SELLING, today, today]
  if (categoryId) {
    const [root] = await knex("product_category")
      .select("mpath", "handle")
      .where({ id: categoryId, is_active: true, is_internal: false })
      .whereNull("deleted_at")
    if (!root) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Category not found.")
    const inTree = `exists (select 1 from product_category_product pcp join product_category c on c.id = pcp.product_category_id
        where pcp.product_id = p.id and c.deleted_at is null and c.is_active and not c.is_internal and (c.mpath = ? or c.mpath like ?))`
    const audience = audienceOf(root.handle)
    where.push(audience ? `(${inTree} or ${suitsSql("suits.name = ?")})` : inTree)
    bind.push(root.mpath, `${root.mpath}.%`, ...(audience ? [audience] : []))
  }
  return { where, bind }
}

/**
 * @param onlyIds restrict to these products (e.g. a shopper's wishlist, #86);
 *   the usual visibility rules still apply.
 */
export async function listStoreProducts(container: MedusaContainer, channelIds: string[], q: StoreListingQueryType, onlyIds?: string[]) {
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  if (!channelIds.length) return { products: [] as ProductCard[], count: 0, limit: q.limit, offset: q.offset }
  if (q.attr && !q.category_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Pick a category before filtering by size or type.")
  }

  const { where, bind } = await visibleProductsWhere(container, channelIds, q.category_id)

  if (q.category_id) {
    if (q.attr) {
      const set = await getAttributeSetForCategory(container, q.category_id)
      for (const [code, raw] of Object.entries(q.attr)) {
        const attribute = set?.attributes.find((a) => a.code === code && a.is_filterable)
        if (!attribute) throw new MedusaError(MedusaError.Types.INVALID_DATA, `"${code}" isn't a filter for this category.`)
        const values = [...new Set(Array.isArray(raw) ? raw : [raw])]
        if (attribute.is_variant_axis) {
          // Sizes and colours are product options: match any variant's option value.
          where.push(
            `exists (select 1 from product_variant pv
              join product_variant_option pvo on pvo.variant_id = pv.id
              join product_option_value pov on pov.id = pvo.option_value_id and pov.deleted_at is null
              join product_option po on po.id = pov.option_id and po.deleted_at is null
              where pv.product_id = p.id and pv.deleted_at is null and lower(po.title) = lower(?) and pov.value = any(?))`
          )
          bind.push(attribute.label, values)
        } else if (attribute.type === "select" || attribute.type === "multi_select" || attribute.type === "boolean") {
          const match =
            attribute.type === "multi_select"
              ? "av.value \\?| ?::text[]"
              : attribute.type === "boolean"
                ? "av.value = to_jsonb(?::boolean)"
                : "av.value #>> '{}' = any(?)"
          where.push(
            `exists (select 1 from product_product_attribute_set_attribute_value l
              join attribute_value av on av.id = l.attribute_value_id and av.deleted_at is null
              where l.product_id = p.id and l.deleted_at is null and av.attribute_id = ? and ${match})`
          )
          bind.push(attribute.id, attribute.type === "boolean" ? values[0] === "true" : values)
        } else {
          throw new MedusaError(MedusaError.Types.INVALID_DATA, `"${code}" can't be used as a filter.`)
        }
      }
    }
  }

  if (q.brand) {
    where.push(
      `exists (select 1 from product_product_product_brand_product_brand lb
        join product_brand b on b.id = lb.product_brand_id and b.deleted_at is null
        where lb.product_id = p.id and lb.deleted_at is null and b.handle = any(?))`
    )
    bind.push([...new Set(Array.isArray(q.brand) ? q.brand : [q.brand])])
  }

  if (onlyIds) {
    if (!onlyIds.length) return { products: [] as ProductCard[], count: 0, limit: q.limit, offset: q.offset }
    where.push("p.id = any(?)")
    bind.push(onlyIds)
  }

  const inName: string[] = []
  const inNameBind: string[] = []
  if (q.q) {
    // Words are corrected against the whole shop, so a filter never changes what was searched for.
    const terms = (await searchTerms(container, q.q, await visibleProductsWhere(container, channelIds))).map(matches)
    if (!terms.length) return { products: [] as ProductCard[], count: 0, limit: q.limit, offset: q.offset }
    for (const t of terms) {
      where.push(t.anywhere.sql)
      bind.push(...t.anywhere.bind)
      inName.push(t.inName.sql)
      inNameBind.push(...t.inName.bind)
    }
  }

  const outer: string[] = []
  const outerBind: any[] = []
  if (q.mikes_pick) outer.push("v.is_mikes_pick")
  if (q.on_sale) outer.push("v.was is not null")
  if (q.min_price !== undefined) {
    outer.push("v.effective >= ?")
    outerBind.push(q.min_price)
  }
  if (q.max_price !== undefined) {
    outer.push("v.effective <= ?")
    outerBind.push(q.max_price)
  }

  const sql = `
    with visible as (
      select p.id, p.handle, p.title, p.thumbnail, p.created_at, ${inName.join(" and ") || "true"} as in_name
      from product p
      where ${where.join(" and ")}
    ),
    variant_prices as (
      select pv.product_id, pv.id as variant_id, min(pr.amount) as effective
      from product_variant pv
      join product_variant_price_set pvps on pvps.variant_id = pv.id and pvps.deleted_at is null
      join price pr on pr.price_set_id = pvps.price_set_id and pr.deleted_at is null
                   and pr.currency_code = 'inr' and coalesce(pr.rules_count, 0) = 0
      left join price_list pl on pl.id = pr.price_list_id
      where pv.deleted_at is null and pv.product_id in (select id from visible)
        and (pr.price_list_id is null or (pl.deleted_at is null and pl.status = 'active' and pl.type = 'sale'
             and coalesce(pl.rules_count, 0) = 0
             and (pl.starts_at is null or pl.starts_at <= now()) and (pl.ends_at is null or pl.ends_at > now())))
      group by pv.product_id, pv.id
    ),
    -- The cheapest variant with its own old price; of equal ones, the one with the lowest (or no) old price.
    prices as (
      select distinct on (vp.product_id) vp.product_id, vp.effective, pp.prior_amount as was
      from variant_prices vp
      left join price_period pp on pp.variant_id = vp.variant_id and pp.to_at is null and pp.deleted_at is null and pp.amount = vp.effective
      order by vp.product_id, vp.effective, pp.prior_amount nulls first
    ),
    rows as (
      select v.*, pr.effective, pr.was, coalesce(cur.is_mikes_pick, false) as is_mikes_pick, cur.why_picked, mb.name as brand,
             (select c.name from product_category_product pcp join product_category c on c.id = pcp.product_category_id and c.deleted_at is null
               and c.is_active and not c.is_internal
               where pcp.product_id = v.id order by c.rank, c.name limit 1) as category,
             (select i.url from image i where i.product_id = v.id and i.deleted_at is null order by i.rank offset 1 limit 1) as hover_image
      from visible v
      left join prices pr on pr.product_id = v.id
      left join product_product_curation_product_curation lc on lc.product_id = v.id and lc.deleted_at is null
      left join product_curation cur on cur.id = lc.product_curation_id and cur.deleted_at is null
      left join product_product_product_brand_product_brand lb on lb.product_id = v.id and lb.deleted_at is null
      left join product_brand mb on mb.id = lb.product_brand_id and mb.deleted_at is null
    )
    select v.*, count(*) over() as total
    from rows v
    ${outer.length ? `where ${outer.join(" and ")}` : ""}
    order by ${ORDER[q.sort]}
    limit ? offset ?`

  const { rows } = await knex.raw(sql, [...inNameBind, ...bind, ...outerBind, q.limit, q.offset])
  const products: ProductCard[] = rows.map((r: Record<string, any>) => {
    return {
      id: r.id,
      handle: r.handle,
      title: r.title,
      thumbnail: r.thumbnail,
      brand: r.brand ?? null,
      category: r.category ?? null,
      why_picked: r.why_picked ?? null,
      hover_image: r.hover_image ?? null,
      is_mikes_pick: r.is_mikes_pick,
      price: r.effective === null ? null : Number(r.effective),
      original_price: r.was === null ? null : Number(r.was),
    }
  })
  return { products, count: rows.length ? Number(rows[0].total) : 0, limit: q.limit, offset: q.offset }
}
