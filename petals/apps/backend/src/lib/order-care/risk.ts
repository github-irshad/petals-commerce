import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { packageState } from "../shopper-orders"
import { PACKAGE_TRACKING_MODULE } from "../../modules/package-tracking"
import type PackageTrackingModuleService from "../../modules/package-tracking/service"

/*
 * Return-abuse risk v1 (#45, PRD §5 Returns): from the shopper's own order
 * history only (no device or IP signals). Points per signal; the level comes
 * from the total. Medium: photos are required on every returned item and the
 * return goes to team review instead of being approved at once. High: the
 * same, and no cash on delivery (src/lib/cod.ts, reason "account").
 * Thresholds live in one object so they can move to brand_config later.
 */
export const RISK_RULES = {
  new_account_days: 30,
  new_account_points: 1,
  lookback_days: 90,
  // Returns in the lookback window (this one not counted): [at least, points]
  returns: [[6, 3], [4, 2], [2, 1]] as [number, number][],
  // Returned items / delivered items, once at least `min_delivered` items were delivered.
  min_delivered: 3,
  return_rate: [[0.5, 2], [0.3, 1]] as [number, number][],
  // COD parcels refused at the door (RTO for COD; counted once couriers report it, #91).
  refused_cod_points: 2,
  medium_from: 2,
  high_from: 4,
}

export type RiskLevel = "low" | "medium" | "high"
export type Risk = { level: RiskLevel; score: number; reasons: string[]; signals: { account_age_days: number; returns_90d: number; returned_items: number; delivered_items: number; return_rate: number; refused_cod: number } }

const pick = (table: [number, number][], v: number) => table.find(([min]) => v >= min)?.[1] ?? 0

/** Refused COD parcels (#91): cash-on-delivery packages sent back (RTO) after a delivery attempt the shopper refused. */
async function refusedCodParcels(container: MedusaContainer, customerId: string) {
  const orderIds = await codOrderIds(container, customerId)
  if (!orderIds.length) return 0
  const tracking = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
  const refused = await tracking.listShipmentEvents({ order_id: orderIds, event: "delivery_attempted", ndr_reason: "refused" }, { select: ["order_id"] })
  const sent = await tracking.listPackageShipments({ order_id: [...new Set(refused.map((e) => e.order_id))], package_status: ["rto", "rto_delivered"] }, { select: ["id"] })
  return sent.length
}

async function codOrderIds(container: MedusaContainer, customerId: string) {
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const mine = await groups.listOrderGroups({ customer_id: customerId }, { select: ["id"], take: 500 })
  if (!mine.length) return []
  const terms = await groups.listOrderTerms({ order_group_id: mine.map((g) => g.id), cod: true }, { select: ["order_id"] })
  return terms.map((t) => t.order_id)
}

export async function returnRisk(container: MedusaContainer, customerId: string, now = new Date()): Promise<Risk> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const since = new Date(now.getTime() - RISK_RULES.lookback_days * 86_400_000)
  const [{ data: customers }, recent, all, myGroups, refused] = await Promise.all([
    query.graph({ entity: "customer", fields: ["id", "created_at"], filters: { id: customerId } }),
    care.listReturnRequests({ customer_id: customerId, created_at: { $gte: since }, status: { $nin: ["cancelled"] } } as never, { select: ["id"] }),
    care.listReturnRequests({ customer_id: customerId, status: { $nin: ["cancelled", "rejected", "closed"] } } as never, { select: ["id"], relations: ["items"] }),
    groups.listOrderGroups({ customer_id: customerId }, { relations: ["allocations"], take: 500 }),
    refusedCodParcels(container, customerId),
  ])
  const created = (customers[0] as { created_at?: string } | undefined)?.created_at
  const ageDays = created ? Math.floor((now.getTime() - new Date(created).getTime()) / 86_400_000) : 0
  const orderIds = myGroups.flatMap((g) => g.allocations.map((a) => a.order_id))
  let delivered = 0
  if (orderIds.length) {
    const { data } = await query.graph({ entity: "order", fields: ["id", "status", "canceled_at", "fulfillments.delivered_at", "fulfillments.shipped_at", "fulfillments.packed_at", "fulfillments.canceled_at", "returns.status", "items.quantity"], filters: { id: orderIds } })
    for (const o of data as Record<string, any>[]) {
      const s = packageState(o)
      if (s.delivered_at) delivered += ((o.items ?? []) as { quantity: unknown }[]).reduce((a, i) => a + Number(i?.quantity ?? 0), 0)
    }
  }
  const returnedItems = all.reduce((a, r) => a + (r.items ?? []).reduce((b, i) => b + Number(i.quantity), 0), 0)
  const rate = delivered ? returnedItems / delivered : 0
  const reasons: string[] = []
  let score = 0
  if (ageDays < RISK_RULES.new_account_days) {
    score += RISK_RULES.new_account_points
    reasons.push(`Account is ${ageDays} ${ageDays === 1 ? "day" : "days"} old`)
  }
  const r = pick(RISK_RULES.returns, recent.length)
  if (r) {
    score += r
    reasons.push(`${recent.length} returns in the last ${RISK_RULES.lookback_days} days`)
  }
  if (delivered >= RISK_RULES.min_delivered) {
    const p = pick(RISK_RULES.return_rate, rate)
    if (p) {
      score += p
      reasons.push(`Returned ${returnedItems} of ${delivered} delivered items (${Math.round(rate * 100)}%)`)
    }
  }
  if (refused) {
    score += refused * RISK_RULES.refused_cod_points
    reasons.push(`${refused} cash on delivery ${refused === 1 ? "parcel" : "parcels"} refused`)
  }
  const level: RiskLevel = score >= RISK_RULES.high_from ? "high" : score >= RISK_RULES.medium_from ? "medium" : "low"
  return { level, score, reasons, signals: { account_age_days: ageDays, returns_90d: recent.length, returned_items: returnedItems, delivered_items: delivered, return_rate: Math.round(rate * 1000) / 1000, refused_cod: refused } }
}
