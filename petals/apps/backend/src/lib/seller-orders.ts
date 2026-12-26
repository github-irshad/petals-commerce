import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { ORDER_CARE_MODULE } from "../modules/order-care"
import type OrderCareModuleService from "../modules/order-care/service"
import { cancelPackageWorkflow } from "../workflows/cancel-package"
import { CANCEL_REASON_LABEL, NOT_ACCEPTED } from "./order-care/cancel"
import { groupNumber } from "./order-group/number"
import { packageState, STATUS_FIELDS, type PackageStatus } from "./shopper-orders"

/*
 * The seller's order queue (#113, design canvas "Seller Centre · Orders").
 * One row is one package (seller order). Tabs follow lifecycles §2; the SQL
 * CASE mirrors `packageState` so tabs can be counted and paged in Postgres.
 * Sellers see only what packing needs: first name, city and pincode, never
 * the shopper's phone, email or street address.
 */

export const SELLER_ORDER_TABS = ["new", "to_pack", "ready_to_ship", "shipped", "returns", "cancelled"] as const
export type SellerOrderTab = (typeof SELLER_ORDER_TABS)[number]

/** GET /seller/v1/orders query. */
export const SellerOrdersQuery = z
  .object({
    tab: z.enum(SELLER_ORDER_TABS).default("new"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
export type SellerOrdersQueryType = z.infer<typeof SellerOrdersQuery>

/** Lifecycles §2, "Seller sees". */
export const SELLER_STATUS_LABEL: Record<PackageStatus, string> = {
  placed: "New order",
  accepted: "To pack",
  packed: "Ready for pickup",
  shipped: "In transit",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  delivery_failed: "Delivery failed",
  rto: "Coming back",
  rto_delivered: "Back with you, check the item",
  lost_or_damaged: "Lost in transit",
  return_requested: "Return requested",
  returned: "Returned",
  cancelled: "Cancelled",
}

const ORDER_ID = /^order_[A-Za-z0-9]{1,60}$/
export const isOrderId = (id: unknown): id is string => typeof id === "string" && ORDER_ID.test(id)

// Live (not cancelled) fulfilments of an order "o".
const FULFILMENTS = `
  select bool_or(f.packed_at is not null) as packed,
         bool_or(f.shipped_at is not null or f.delivered_at is not null) as shipped
  from order_fulfillment ofl
  join fulfillment f on f.id = ofl.fulfillment_id and f.deleted_at is null and f.canceled_at is null
  where ofl.order_id = o.id and ofl.deleted_at is null`

// Every package of one seller with its tab. Ownership: the seller id is always the first parameter.
const MINE = `
  with mine as (
    select o.id, g.created_at as placed_at, t.accept_by, t.dispatch_by,
      case
        when o.status = 'canceled' or o.canceled_at is not null then 'cancelled'
        when exists (select 1 from "return" r where r.order_id = o.id and r.deleted_at is null and r.status <> 'canceled') then 'returns'
        when s.package_status = 'cancelled' then 'cancelled'
        when s.package_status = 'rto_delivered' then 'returns'
        when s.package_status in ('shipped', 'out_for_delivery', 'delivered', 'delivery_failed', 'rto', 'lost_or_damaged') then 'shipped'
        when f.shipped then 'shipped'
        when f.packed then 'ready_to_ship'
        when a.id is not null then 'to_pack'
        else 'new'
      end as tab
    from payment_allocation pa
    join order_group g on g.id = pa.order_group_id and g.deleted_at is null
    join "order" o on o.id = pa.order_id and o.deleted_at is null
    left join order_terms t on t.order_id = o.id and t.deleted_at is null
    left join package_shipment s on s.order_id = o.id and s.deleted_at is null
    left join package_acceptance a on a.order_id = o.id and a.deleted_at is null
    left join lateral (${FULFILMENTS}) f on true
    where pa.seller_id = ? and pa.deleted_at is null
  )`

/** What needs doing first comes first; finished tabs show the newest first. */
const ORDER_BY: Record<SellerOrderTab, string> = {
  new: "accept_by asc nulls last, placed_at asc, id",
  to_pack: "dispatch_by asc nulls last, placed_at asc, id",
  ready_to_ship: "dispatch_by asc nulls last, placed_at asc, id",
  shipped: "placed_at desc, id",
  returns: "placed_at desc, id",
  cancelled: "placed_at desc, id",
}

type Row = Record<string, any>
type Knex = { raw: (sql: string, params?: unknown[]) => Promise<{ rows: Row[] }> }
const pg = (container: MedusaContainer) => container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Knex
const at = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

export type SellerOrderCounts = Record<SellerOrderTab, number>

/** How many of the seller's orders are in each tab. */
export async function sellerOrderCounts(container: MedusaContainer, sellerId: string): Promise<SellerOrderCounts> {
  const counts = Object.fromEntries(SELLER_ORDER_TABS.map((t) => [t, 0])) as SellerOrderCounts
  if (!sellerId) return counts
  const { rows } = await pg(container).raw(`${MINE} select tab, count(*)::int as n from mine group by tab`, [sellerId])
  for (const r of rows) counts[r.tab as SellerOrderTab] = r.n
  return counts
}

const CARD_FIELDS = [
  ...STATUS_FIELDS,
  "currency_code",
  "shipping_address.first_name",
  "shipping_address.city",
  "shipping_address.postal_code",
  "items.id",
  "items.title",
  "items.product_title",
  "items.variant_title",
  "items.variant_sku",
  "items.quantity",
  "items.thumbnail",
]

/** GET /seller/v1/orders: one tab of the seller's orders, with the counts of every tab. */
export async function listSellerOrders(container: MedusaContainer, sellerId: string, { tab, limit, offset }: SellerOrdersQueryType, now = new Date()) {
  const [counts, page] = await Promise.all([
    sellerOrderCounts(container, sellerId),
    pg(container).raw(`${MINE} select id from mine where tab = ? order by ${ORDER_BY[tab]} limit ? offset ?`, [sellerId, tab, limit, offset]),
  ])
  const orders = await sellerOrderCards(container, sellerId, page.rows.map((r) => r.id as string), now)
  return { orders, count: counts[tab], counts, limit, offset }
}

async function sellerOrderCards(container: MedusaContainer, sellerId: string, ids: string[], now: Date) {
  if (!sellerId || !ids.length) return []
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [{ data: allocations }, { data: rows }, { data: terms }, cancellations] = await Promise.all([
    query.graph({ entity: "payment_allocation", fields: ["order_id", "amount", "order_group.display_id", "order_group.created_at"], filters: { order_id: ids, seller_id: sellerId } }),
    query.graph({ entity: "order", fields: CARD_FIELDS, filters: { id: ids } }),
    query.graph({ entity: "order_terms", fields: ["order_id", "accept_by", "dispatch_by", "cod"], filters: { order_id: ids } }),
    care.listPackageCancellations({ order_id: ids, status: "cancelled" }, { select: ["order_id", "reason", "requested_by"] }),
  ])
  const orderOf = new Map((rows as Row[]).map((o) => [o.id as string, o]))
  const termsOf = new Map((terms as Row[]).map((t) => [t.order_id as string, t]))
  const cancelOf = new Map(cancellations.map((c) => [c.order_id, c]))
  const mine = new Map((allocations as Row[]).map((a) => [a.order_id as string, a]))
  return ids.flatMap((id) => {
    const o = orderOf.get(id)
    const a = mine.get(id)
    if (!o || !a) return []
    const { status, shipped_at } = packageState(o)
    const t = termsOf.get(id)
    const cancelled = cancelOf.get(id)
    const waiting = status === "placed" || status === "accepted" || status === "packed"
    const dispatchBy = at(t?.dispatch_by)
    return [
      {
        order_id: id,
        number: groupNumber(a.order_group?.display_id),
        placed_at: at(a.order_group?.created_at),
        status,
        label: SELLER_STATUS_LABEL[status],
        // Only while it still matters.
        accept_by: status === "placed" ? at(t?.accept_by) : null,
        dispatch_by: waiting ? dispatchBy : null,
        late: waiting && !!dispatchBy && new Date(dispatchBy) < now,
        shipped_at,
        customer: { first_name: (o.shipping_address?.first_name as string | null) ?? null, city: (o.shipping_address?.city as string | null) ?? null, postal_code: (o.shipping_address?.postal_code as string | null) ?? null },
        cod: !!t?.cod,
        total: Number(a.amount),
        currency_code: o.currency_code as string,
        items: ((o.items ?? []) as Row[]).filter(Boolean).map((i) => ({
          id: i.id as string,
          title: (i.product_title ?? i.title) as string,
          variant: (i.variant_title as string | null) ?? null,
          sku: (i.variant_sku as string | null) ?? null,
          quantity: Number(i.quantity),
          thumbnail: (i.thumbnail as string | null) ?? null,
        })),
        cancellation: cancelled ? { by: cancelled.requested_by, reason: CANCEL_REASON_LABEL[cancelled.reason] ?? cancelled.reason } : null,
        can_accept: status === "placed",
        can_decline: status === "placed" || status === "accepted",
      },
    ]
  })
}

/** The seller's own order as the queue shows it; a 404 for anyone else's, so ids reveal nothing. */
export async function ownSellerOrder(container: MedusaContainer, sellerId: string, orderId: string) {
  const [order] = isOrderId(orderId) ? await sellerOrderCards(container, sellerId, [orderId], new Date()) : []
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found.")
  return order
}

/** At most this many per run; the rest go in the next run, five minutes later. */
const BATCH = 100

const OVERDUE = `
  select t.order_id
  from order_terms t
  join "order" o on o.id = t.order_id and o.deleted_at is null and o.status = 'pending' and o.canceled_at is null
  left join package_shipment s on s.order_id = o.id and s.deleted_at is null
  left join package_acceptance a on a.order_id = o.id and a.deleted_at is null
  left join lateral (${FULFILMENTS}) f on true
  where t.deleted_at is null and t.accept_by <= ? and a.id is null and s.id is null
    and not coalesce(f.packed or f.shipped, false)
  order by t.accept_by
  limit ?`

/**
 * Cancels orders their seller didn't accept in time (#113, lifecycles §2
 * timers): stock released, the package's share refunded, the shopper and the
 * seller told. The workflow checks each one again under the bag's lock, so
 * an order accepted a moment ago is left alone.
 */
export async function cancelUnacceptedOrders(container: MedusaContainer, now = new Date()) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const { rows } = await pg(container).raw(OVERDUE, [now, BATCH])
  let cancelled = 0
  let failed = 0
  for (const { order_id } of rows as { order_id: string }[]) {
    try {
      await cancelPackageWorkflow(container).run({ input: { order_id, by: "system", actor_id: null, reason: NOT_ACCEPTED } })
      cancelled++
    } catch (e) {
      failed++
      logger.warn(`Unaccepted order ${order_id} not cancelled: ${(e as Error).message}`)
    }
  }
  return { cancelled, failed }
}
