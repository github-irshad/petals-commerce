import { getAttributeSetForCategory } from "./attributes"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { BASE_PRICE_FIELDS, isBasePrice } from "./listing"
import { feePreviewer } from "./fees"
import { packageView } from "./package-size"
import { findSellerStockLocation } from "./seller-stock-location"

export const SELLER_LIST_STATUSES = ["draft", "pending", "live", "sent_back", "inactive"] as const

export const SellerProductsQuery = z
  .object({
    status: z.enum(SELLER_LIST_STATUSES).optional(),
    q: z.string().trim().min(1).max(80).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).max(10_000).default(0),
  })
  .strict()
export type SellerProductsQueryType = z.infer<typeof SellerProductsQuery>

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

// The seller's own products with their review status (no listing yet = draft).
const OWN = `
  from seller_seller_product_product sp
  join product p on p.id = sp.product_id and p.deleted_at is null
  left join product_product_product_approval_listing pl on pl.product_id = p.id and pl.deleted_at is null
  left join listing l on l.id = pl.listing_id and l.deleted_at is null
  where sp.seller_id = ? and sp.deleted_at is null`

/**
 * Seller Centre products table (board #108): one page of the seller's own
 * products (by status tab and name/SKU search), with each variant's price,
 * MRP, stock at the seller's location and a "You get" preview, plus the
 * count for every tab. Three queries per page, whatever its size.
 */
export async function listSellerProducts(container: MedusaContainer, sellerId: string, q: SellerProductsQueryType) {
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  const search: string[] = []
  const searchBind: string[] = []
  if (q.q) {
    search.push(`(p.title ilike ? or exists (select 1 from product_variant v where v.product_id = p.id and v.deleted_at is null and v.sku ilike ?))`)
    searchBind.push(like(q.q), like(q.q))
  }
  const searchSql = search.length ? ` and ${search.join(" and ")}` : ""

  const [counts, page] = await Promise.all([
    knex.raw(`select coalesce(l.status, 'draft') as status, count(*)::int as n ${OWN}${searchSql} group by 1`, [sellerId, ...searchBind]),
    knex.raw(
      `select p.id, count(*) over()::int as total ${OWN}${searchSql}
       ${q.status ? "and coalesce(l.status, 'draft') = ?" : ""}
       order by p.updated_at desc, p.id
       limit ? offset ?`,
      [sellerId, ...searchBind, ...(q.status ? [q.status] : []), q.limit, q.offset]
    ),
  ])
  const tabs = Object.fromEntries(SELLER_LIST_STATUSES.map((s) => [s, 0])) as Record<string, number>
  for (const r of counts.rows as { status: string; n: number }[]) tabs[r.status] = r.n
  const ids = (page.rows as { id: string }[]).map((r) => r.id)
  const count = page.rows.length ? Number(page.rows[0].total) : 0
  if (!ids.length) return { products: [], count, tabs, limit: q.limit, offset: q.offset }

  const locationId = await findSellerStockLocation(container, sellerId)
  const [{ data }, stock, youGet] = await Promise.all([
    query.graph({
      entity: "product",
      fields: [
        "id",
        "title",
        "handle",
        "status",
        "thumbnail",
        "created_at",
        "updated_at",
        "listing.status",
        "listing.sent_back_reason",
        "listing.submitted_at",
        "listing.reviewed_at",
        "product_brand.name",
        "categories.id",
        "product_declaration.mrp",
        "variants.id",
        "variants.title",
        "variants.sku",
        "variants.weight",
        "variants.length",
        "variants.width",
        "variants.height",
        "variants.manage_inventory",
        "variants.variant_rank",
        "variants.created_at",
        ...BASE_PRICE_FIELDS,
      ],
      filters: { id: ids },
    }),
    locationId
      ? knex.raw(
          `select pvi.variant_id, sum(il.stocked_quantity - il.reserved_quantity)::int as available
           from product_variant_inventory_item pvi
           join inventory_level il on il.inventory_item_id = pvi.inventory_item_id and il.deleted_at is null and il.location_id = ?
           join product_variant v on v.id = pvi.variant_id and v.deleted_at is null and v.product_id = any(?)
           where pvi.deleted_at is null
           group by pvi.variant_id`,
          [locationId, ids]
        )
      : Promise.resolve({ rows: [] }),
    feePreviewer(container),
  ])
  // Which products count stock by batch (#110): one lookup per category, not per product.
  const categoryIds = [...new Set((data as any[]).flatMap((p) => (p.categories ?? []).map((c: { id: string }) => c?.id)).filter(Boolean))] as string[]
  const sets = new Map(await Promise.all(categoryIds.map(async (id) => [id, await getAttributeSetForCategory(container, id)] as const)))
  const available = new Map((stock.rows as { variant_id: string; available: number }[]).map((r) => [r.variant_id, r.available]))

  const byId = new Map((data as any[]).map((p) => [p.id, p]))
  const products = ids
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((p) => {
      const categories = ((p.categories ?? []) as ({ id: string } | null)[]).map((c) => c?.id).filter((id): id is string => !!id)
      const mrp = (p.product_declaration?.mrp ?? {}) as Record<string, number>
      return {
        id: p.id,
        title: p.title,
        handle: p.handle,
        status: p.status,
        thumbnail: p.thumbnail,
        created_at: p.created_at,
        updated_at: p.updated_at,
        listing: p.listing
          ? { status: p.listing.status, sent_back_reason: p.listing.sent_back_reason, submitted_at: p.listing.submitted_at, reviewed_at: p.listing.reviewed_at }
          : { status: "draft", sent_back_reason: null, submitted_at: null, reviewed_at: null },
        brand: p.product_brand?.name ?? null,
        tracks_batches: (p.categories ?? []).some((c: { id: string } | null) => c && sets.get(c.id)?.tracks_batches),
        // In the order the seller created them (rank, then creation time).
        variants: [...(p.variants ?? [])]
          .sort((a: any, b: any) => (a.variant_rank ?? 0) - (b.variant_rank ?? 0) || new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || (a.id < b.id ? -1 : 1))
          .map((v: any) => {
          const base = (v.prices ?? []).find((pr: any) => isBasePrice(pr) && pr.currency_code === "inr")
          const price = base ? Number(base.amount) : null
          return {
            id: v.id,
            title: v.title,
            sku: v.sku,
            price,
            mrp: mrp[v.id] ?? null,
            stock: v.manage_inventory ? (available.get(v.id) ?? 0) : null,
            // Packed weight and size; package_missing asks the seller to fill them in (#207).
            ...packageView(v),
            ...(price !== null ? youGet(price, categories) : { fees: null, you_get: null }),
          }
        }),
      }
    })
  return { products, count, tabs, limit: q.limit, offset: q.offset }
}
