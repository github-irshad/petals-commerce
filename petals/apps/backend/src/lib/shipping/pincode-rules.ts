import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { deliveryRulesFor } from "../delivery"
import type { ShippingRulesType } from "../delivery/rules"

/*
 * What past deliveries say about a PIN code (#117, lifecycles §5): how many
 * parcels came back (RTO), and which couriers wouldn't deliver to the door.
 * Worked out from the shipments when asked, never stored, so a mark fades by
 * itself once the deliveries behind it are older than the window. The rules
 * our team sets by hand live in brand_config.shipping_rules.
 */
export const PINCODE_RULES = {
  lookback_days: 90,
  // Flagged for a look (cash on delivery off?) from this many finished parcels and this share sent back.
  min_finished: 5,
  rto_rate: 0.3,
  // A courier is avoided at a PIN code from this many parcels it wouldn't take to the door.
  doorstep_refusals: 2,
}

/** GET /admin/v1/brand-configs/:id/pincodes query. */
export const PincodeReportQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20), offset: z.coerce.number().int().min(0).max(100_000).default(0) }).strict()

type Row = Record<string, any>
type Knex = { raw: (sql: string, params?: unknown[]) => Promise<{ rows: Row[] }> }
const pg = (container: MedusaContainer) => container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Knex
const since = (now: Date) => new Date(now.getTime() - PINCODE_RULES.lookback_days * 86_400_000)

/** "Blue Dart Surface" and "bluedart" are the same courier. */
const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "")
export const sameCourier = (given: string, avoided: string) => {
  const a = plain(avoided)
  return a.length > 0 && plain(given).includes(a)
}

export type AvoidedCourier = { courier: string; why: "team" | "doorstep" }

// Parcels a courier we booked wouldn't take to the door. A seller's own courier says nothing about ours.
const DOORSTEP = `
  select oa.postal_code as pincode, s.courier_name as courier, count(distinct e.order_id)::int as refusals
  from shipment_event e
  join package_shipment s on s.order_id = e.order_id and s.deleted_at is null and s.provider <> 'self_ship'
  join "order" o on o.id = e.order_id and o.deleted_at is null
  join order_address oa on oa.id = o.shipping_address_id
  where e.deleted_at is null and e.ndr_reason = 'courier_refused' and e.occurred_at >= ? and o.sales_channel_id = ?`

/** Couriers not to book for a PIN code: the team's list, then those that keep refusing doorstep delivery there. */
export async function avoidedCouriers(container: MedusaContainer, channelId: string | null, pincode: string | null, now = new Date()): Promise<AvoidedCourier[]> {
  if (!channelId || !pincode) return []
  const [{ rules }, { rows }] = await Promise.all([
    deliveryRulesFor(container, [channelId]),
    pg(container).raw(`${DOORSTEP} and oa.postal_code = ? group by 1, 2 having count(distinct e.order_id) >= ? order by 2`, [since(now), channelId, pincode, PINCODE_RULES.doorstep_refusals]),
  ])
  const byTeam = teamAvoids(rules, pincode)
  return [...byTeam.map((courier) => ({ courier, why: "team" as const })), ...rows.filter((r) => !byTeam.some((c) => sameCourier(r.courier, c))).map((r) => ({ courier: r.courier as string, why: "doorstep" as const }))]
}

export const teamAvoids = (rules: ShippingRulesType, pincode: string) => [...new Set(rules.avoid_couriers.filter((r) => pincode.startsWith(r.pincode)).map((r) => r.courier))]

/** Couriers to avoid for one package, from its delivery address. */
export async function avoidedCouriersFor(container: MedusaContainer, orderId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "sales_channel_id", "shipping_address.postal_code"], filters: { id: orderId } })
  const order = data[0] as Row | undefined
  const pincode = (order?.shipping_address?.postal_code as string | undefined)?.trim() || null
  return { pincode, couriers: await avoidedCouriers(container, order?.sales_channel_id ?? null, pincode) }
}

/** Refuses a courier the rules avoid at the package's PIN code. */
export async function assertCourierAllowed(container: MedusaContainer, orderId: string, courierName: string) {
  const { pincode, couriers } = await avoidedCouriersFor(container, orderId)
  const hit = couriers.find((c) => sameCourier(courierName, c.courier))
  if (!hit) return
  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    `${hit.courier} is avoided at ${pincode}${hit.why === "doorstep" ? " because it keeps refusing to deliver to the door" : ""}. Book another courier, or confirm that it already has this parcel.`
  )
}

const RATES = `
  select oa.postal_code as pincode,
    count(*)::int as finished,
    count(*) filter (where s.package_status <> 'delivered')::int as returned,
    count(*) filter (where t.cod)::int as cod_finished,
    count(*) filter (where t.cod and s.package_status <> 'delivered')::int as cod_returned
  from package_shipment s
  join "order" o on o.id = s.order_id and o.deleted_at is null
  join order_address oa on oa.id = o.shipping_address_id
  left join order_terms t on t.order_id = o.id and t.deleted_at is null
  where s.deleted_at is null and s.shipped_at >= ? and o.sales_channel_id = ?
    and s.package_status in ('delivered', 'rto', 'rto_delivered')
    -- The courier's fault, not the place's: those count against the courier instead.
    and not (s.package_status <> 'delivered' and coalesce(s.ndr_reason, '') = 'courier_refused')
  group by 1
  having count(*) filter (where s.package_status <> 'delivered') > 0`

/** GET /admin/v1/brand-configs/:id/pincodes: PIN codes parcels came back from (worst first) and couriers that refused the door. */
export async function pincodeReport(container: MedusaContainer, channelId: string, { limit, offset }: { limit: number; offset: number }, now = new Date()) {
  const [{ rows }, { rows: total }, { rows: doorstep }] = await Promise.all([
    pg(container).raw(`select * from (${RATES}) r order by returned::float / finished desc, returned desc, pincode limit ? offset ?`, [since(now), channelId, limit, offset]),
    pg(container).raw(`select count(*)::int as n from (${RATES}) r`, [since(now), channelId]),
    pg(container).raw(`${DOORSTEP} group by 1, 2 order by 3 desc, 1, 2 limit 50`, [since(now), channelId]),
  ])
  return {
    pincodes: rows.map((r) => ({
      pincode: r.pincode as string,
      finished: r.finished as number,
      returned: r.returned as number,
      cod_finished: r.cod_finished as number,
      cod_returned: r.cod_returned as number,
      rto_rate: Math.round((r.returned / r.finished) * 1000) / 1000,
      flagged: isFlagged(r.finished, r.returned),
    })),
    count: total[0].n as number,
    limit,
    offset,
    couriers: doorstep.map((r) => ({ pincode: r.pincode as string, courier: r.courier as string, refusals: r.refusals as number, avoided: r.refusals >= PINCODE_RULES.doorstep_refusals })),
    rules: PINCODE_RULES,
  }
}

export const isFlagged = (finished: number, returned: number) => finished >= PINCODE_RULES.min_finished && returned / finished >= PINCODE_RULES.rto_rate
