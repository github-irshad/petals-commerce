import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { PACKAGE_TRACKING_MODULE } from "../../modules/package-tracking"
import type PackageTrackingModuleService from "../../modules/package-tracking/service"
import { settleCase, type RefundRecord } from "../who-pays"
import { loadPackage } from "./package"
import { issuePackageRefund, MAX_REFUND_ATTEMPTS, planOnlineRefund, refundableLeft, type PackageRefundRow } from "./refunds"

/*
 * Refunds for paid packages that never reached the shopper (#268, lifecycles
 * §7): lost or damaged on the way, or back with the seller. Why it wasn't
 * delivered picks the money rule (#267): the shopper refused it, couldn't be
 * reached, or the courier failed. One refund per shipment (unique on kind +
 * source_id), so a repeated event or the catch-up job never refunds twice.
 * Cash on delivery: nothing was paid, so nothing is refunded.
 */

export const UNDELIVERED_STATUSES = ["lost_or_damaged", "rto_delivered"]

/** Whose doing it was, from the last failed attempt. Anything unclear counts as the courier's, so the shopper gets everything back. */
export function undeliveredCase(status: string, ndrReason: string | null): "refused_prepaid" | "not_reached_prepaid" | "courier_failed" {
  if (status !== "rto_delivered") return "courier_failed"
  if (ndrReason === "refused") return "refused_prepaid"
  return ["not_home", "wrong_address", "unreachable", "rescheduled"].includes(ndrReason ?? "") ? "not_reached_prepaid" : "courier_failed"
}

type Shipment = { id: string; order_id: string; package_status: string; ndr_reason: string | null }

/** Refunds one undelivered package if it is due one; null when nothing is. */
export async function refundUndelivered(container: MedusaContainer, shipment: Shipment): Promise<PackageRefundRow | null> {
  if (!UNDELIVERED_STATUSES.includes(shipment.package_status)) return null
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const existing = async () => (await care.listPackageRefunds({ kind: "undelivered", source_id: shipment.id }, { select: ["id"], take: 1 }))[0]?.id
  let refundId = await existing()
  if (!refundId) {
    const pkg = await loadPackage(container, shipment.order_id)
    if (!pkg || pkg.cod) return null
    const id = undeliveredCase(shipment.package_status, shipment.ndr_reason)
    const { refund: settled } = settleCase(pkg.money, id, { items: pkg.items.reduce((a, i) => a + i.total, 0), delivery: pkg.delivery_paid, online: true })
    let plan: ReturnType<typeof planOnlineRefund> = null
    let problem: string | null = null
    try {
      const left = await refundableLeft(container, pkg)
      if (settled.amount > 0 && left <= 0 && pkg.payments.some((p) => p.captured > 0)) problem = `₹${settled.amount} is due but nothing is left to refund on this package. Check the refunds already made.`
      else plan = planOnlineRefund(pkg, Math.min(settled.amount, left), left)
    } catch (e) {
      problem = (e as Error).message
    }
    if (!plan && !problem) return null
    try {
      const row = await care.createPackageRefunds({
        order_id: pkg.order_id,
        order_group_id: pkg.group_id,
        customer_id: pkg.customer_id,
        kind: "undelivered",
        source_id: shipment.id,
        method: "original",
        amount: plan?.amount ?? 0,
        breakdown: (plan ? { ...settled, case: id } : null) satisfies RefundRecord | null,
        currency_code: pkg.currency_code,
        payment_id: plan?.payment_id ?? null,
        status: problem ? "failed" : "pending",
        // A problem needs a person: the retry job leaves it alone.
        ...(problem ? { error: problem, attempts: MAX_REFUND_ATTEMPTS } : {}),
      })
      if (problem) return row as unknown as PackageRefundRow
      refundId = row.id
    } catch (e) {
      // The unique index: the event and the job got here together. Go on with the row that won.
      refundId = await existing()
      if (!refundId) throw e
    }
  }
  return issuePackageRefund(container, refundId)
}

/** Job: undelivered packages whose event was missed (a crash, a redeploy), from the last 30 days. */
export async function refundMissedUndelivered(container: MedusaContainer, { now = new Date(), max = 50 } = {}) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "package_shipment",
    fields: ["id", "order_id", "package_status", "ndr_reason"],
    filters: { package_status: UNDELIVERED_STATUSES, updated_at: { $gte: new Date(now.getTime() - 30 * 86_400_000) } } as never,
    pagination: { take: 1000, order: { updated_at: "DESC" } },
  })
  const shipments = data as unknown as Shipment[]
  if (!shipments.length) return 0
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [rows, { data: terms }] = await Promise.all([
    care.listPackageRefunds({ kind: "undelivered", source_id: shipments.map((s) => s.id) }, { select: ["source_id"], take: shipments.length }),
    container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order_terms", fields: ["order_id"], filters: { order_id: shipments.map((s) => s.order_id), cod: false } }),
  ])
  const refunded = new Set(rows.map((r) => r.source_id))
  const paid = new Set((terms as { order_id: string }[]).map((t) => t.order_id))
  let made = 0
  for (const s of shipments.filter((s) => !refunded.has(s.id) && paid.has(s.order_id)).slice(0, max)) {
    try {
      if (await refundUndelivered(container, s)) made++
    } catch (e) {
      container.resolve(ContainerRegistrationKeys.LOGGER).error(`Undelivered refund for ${s.order_id} failed: ${(e as Error).message}`)
    }
  }
  return made
}

/** The shipment as it is now, for the event's listener. */
export async function undeliveredShipment(container: MedusaContainer, id: string): Promise<Shipment | null> {
  const tracking = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
  const [row] = await tracking.listPackageShipments({ id }, { select: ["id", "order_id", "package_status", "ndr_reason"], take: 1 })
  return (row as Shipment | undefined) ?? null
}
