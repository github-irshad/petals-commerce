import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { NOT_ACCEPTED } from "../order-care/cancel"
import { METRICS, METRIC_INFO, noNumbers, type Metric, type Numbers } from "./rules"

/*
 * The numbers behind seller performance (#129), counted for many sellers at
 * once: one grouped query per metric, never one per seller. Every query
 * takes the seller ids first and is parameterised.
 */

/** Returns that count against the seller: the item was their mistake and the return went ahead (lifecycles §4). */
const FAULT_REASONS = ["damaged", "different_from_photos", "wrong_item"]
const FAULT_STATUSES = ["approved", "pickup_scheduled", "picked_up", "received", "accepted", "refunded"]

// When an order left the seller and when it arrived: our shipment row, else Medusa's fulfilment.
const MOVES = `
  left join package_shipment s on s.order_id = o.id and s.deleted_at is null
  left join lateral (
    select min(f.shipped_at) as shipped_at, max(f.delivered_at) as delivered_at
    from order_fulfillment ofl
    join fulfillment f on f.id = ofl.fulfillment_id and f.deleted_at is null and f.canceled_at is null
    where ofl.order_id = o.id and ofl.deleted_at is null
  ) f on true`

const NOT_CANCELLED = `o.deleted_at is null and o.status <> 'canceled' and o.canceled_at is null`

type Query = { sql: string; bind: (sellers: string[], since: Date, now: Date) => unknown[] }

const QUERIES: Record<Metric, Query> = {
  order_defect_rate: {
    sql: `
      select t.seller_id, count(*)::int as total,
        count(*) filter (where exists (
          select 1 from package_return r
          join package_return_item i on i.return_request_id = r.id and i.deleted_at is null and i.reason = any(?)
          where r.order_id = o.id and r.deleted_at is null and r.status = any(?)
        ))::int as count
      from order_terms t
      join "order" o on o.id = t.order_id and ${NOT_CANCELLED}
      ${MOVES}
      where t.seller_id = any(?) and t.deleted_at is null
        and coalesce(s.delivered_at, f.delivered_at) > ? and coalesce(s.delivered_at, f.delivered_at) <= ?
      group by t.seller_id`,
    bind: (sellers, since, now) => [FAULT_REASONS, FAULT_STATUSES, sellers, since, now],
  },
  replies_in_time: {
    sql: `
      select seller_id, count(*)::int as total, count(*) filter (where seller_decided_at <= reply_by)::int as count
      from package_return
      where seller_id = any(?) and deleted_at is null and reply_by is not null and created_at > ? and created_at <= ?
        and (seller_decided_at is not null or (reply_by <= ? and status <> 'cancelled'))
      group by seller_id`,
    bind: (sellers, since, now) => [sellers, since, now, now],
  },
  late_dispatch: {
    sql: `
      select t.seller_id, count(*)::int as total,
        count(*) filter (where coalesce(s.shipped_at, f.shipped_at, ?) > t.dispatch_by)::int as count
      from order_terms t
      join "order" o on o.id = t.order_id and ${NOT_CANCELLED}
      ${MOVES}
      where t.seller_id = any(?) and t.deleted_at is null and t.dispatch_by > ? and t.dispatch_by <= ?
      group by t.seller_id`,
    // Not shipped yet counts as shipped now: late, as its deadline has passed.
    bind: (sellers, since, now) => [new Date(now.getTime() + 1), sellers, since, now],
  },
  seller_cancellations: {
    sql: `
      select t.seller_id, count(*)::int as total,
        count(*) filter (where exists (
          select 1 from package_cancellation c
          where c.order_id = t.order_id and c.deleted_at is null and c.status = 'cancelled'
            and (c.requested_by = 'seller' or c.reason = any(?))
        ))::int as count
      from order_terms t
      where t.seller_id = any(?) and t.deleted_at is null and t.placed_at > ? and t.placed_at <= ?
      group by t.seller_id`,
    bind: (sellers, since, now) => [[NOT_ACCEPTED, "seller_cannot_fulfil"], sellers, since, now],
  },
  valid_tracking: {
    sql: `
      select seller_id, count(*)::int as total,
        count(*) filter (where coalesce(tracking_url, '') <> '' or package_status not in ('placed', 'accepted', 'ready_to_ship', 'shipped'))::int as count
      from package_shipment
      where seller_id = any(?) and deleted_at is null and shipped_at > ? and shipped_at <= ?
      group by seller_id`,
    bind: (sellers, since, now) => [sellers, since, now],
  },
}

/** Every metric for these sellers; a seller with no orders gets zeros. */
export async function sellerNumbers(container: MedusaContainer, sellerIds: string[], now = new Date()): Promise<Map<string, Numbers>> {
  const out = new Map(sellerIds.map((id) => [id, noNumbers()]))
  if (!sellerIds.length) return out
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  await Promise.all(
    METRICS.map(async (metric) => {
      const { sql, bind } = QUERIES[metric]
      const since = new Date(now.getTime() - METRIC_INFO[metric].days * 86_400_000)
      const { rows } = await knex.raw(sql, bind(sellerIds, since, now) as never)
      for (const r of rows as { seller_id: string; count: number; total: number }[]) out.get(r.seller_id)![metric] = { count: r.count, total: r.total }
    })
  )
  return out
}
