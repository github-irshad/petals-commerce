import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { refundSources } from "../refund-sources"
import { dueForCheck, MAX_CHECKS, REFUND_FAILED_AT_PROVIDER, refundKey, rowOfKey, type ProviderRefund, type RefundStatusSource } from "../refund-status"
import { lockRefund, type PackageRefundRow } from "./refunds"
import { markReturnRefunded } from "./return-moves"

/*
 * Package refunds the provider accepted and has now paid, or failed (EC-297,
 * lifecycles §7). Paid: refunded, and a return is completed. Failed: the
 * money is still ours, so the refund Medusa recorded comes off the payment
 * and the package again, and the row goes back to failed with a new key for
 * the retry job, or a person in admin, to send. Both can be repeated.
 */

const careOf = (container: MedusaContainer) => container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService

/** The provider's word on one refund, under its lock and from a fresh read. */
async function settle(container: MedusaContainer, rowId: string, refund: ProviderRefund): Promise<PackageRefundRow["status"] | null> {
  return lockRefund(container, rowId, async () => {
    const care = careOf(container)
    const [row] = (await care.listPackageRefunds({ id: rowId }, { take: 1 })) as unknown as PackageRefundRow[]
    // Only the refund this row is waiting for, or has counted as done; an older one that failed is already dealt with.
    const its = row && (row.provider_refund_id ? row.provider_refund_id === refund.id : refund.receipt === refundKey(row.id, row.rounds))
    if (!its || (row.status !== "processing" && row.status !== "refunded")) return row?.status ?? null
    if (refund.status === "pending") {
      await care.updatePackageRefunds({ id: row.id, provider_refund_id: refund.id, provider_checked_at: new Date() })
      return row.status
    }
    if (refund.status === "processed") {
      if (row.status === "processing") await care.updatePackageRefunds({ id: row.id, status: "refunded", provider_refund_id: refund.id, refunded_at: new Date(), error: null })
      // Also when it was already refunded: a run may have stopped in between. Does nothing the second time.
      if (row.kind === "return") await markReturnRefunded(container, row.source_id)
      return "refunded"
    }
    await undoMedusaRefund(container, row)
    await care.updatePackageRefunds({ id: row.id, status: "failed", rounds: row.rounds + 1, provider_refund_id: null, provider_checked_at: null, medusa_refund_id: null, refunded_at: null, error: REFUND_FAILED_AT_PROVIDER })
    container.resolve(ContainerRegistrationKeys.LOGGER).error(`Package refund ${row.id} (${row.kind} on ${row.order_id}): the provider accepted refund ${refund.id}, then failed it.`)
    return "failed"
  })
}

/** Takes the refund that never reached the shopper off the payment and off the package's order. */
async function undoMedusaRefund(container: MedusaContainer, row: PackageRefundRow) {
  if (!row.medusa_refund_id) return
  const orders = container.resolve(Modules.ORDER)
  const shown = await orders.listOrderTransactions({ order_id: row.order_id, reference: "refund", reference_id: row.medusa_refund_id } as never, { select: ["id"] })
  if (shown.length) await orders.softDeleteOrderTransactions(shown.map((t) => t.id))
  // Medusa itself keeps failed refunds this way, out of every total.
  await (container.resolve(Modules.PAYMENT) as unknown as { softDeleteRefunds: (ids: string[]) => Promise<unknown> }).softDeleteRefunds([row.medusa_refund_id])
}

/** From the provider's message. False when the refund isn't a package refund. */
export async function settleRefundFromProvider(container: MedusaContainer, source: RefundStatusSource, named: ProviderRefund): Promise<boolean> {
  const id = named.receipt ? rowOfKey(named.receipt) : null
  const [row] = await careOf(container).listPackageRefunds({ $or: [{ provider_refund_id: named.id }, ...(id ? [{ id }] : [])] } as never, { select: ["id"], take: 1 })
  if (!row) return false
  await settle(container, row.id, await source.get(named.id))
  return true
}

/** Job: asks about refunds still on the way, in case the provider's message was lost. */
export async function checkOpenRefunds(container: MedusaContainer, { now = new Date() } = {}) {
  const [source] = refundSources()
  const out = { refunded: 0, failed: 0 }
  if (!source) return out
  const rows = (await careOf(container).listPackageRefunds({ status: "processing", ...dueForCheck(now) } as never, {
    select: ["id", "provider_refund_id"],
    order: { provider_checked_at: "ASC" },
    take: MAX_CHECKS,
  })) as unknown as { id: string; provider_refund_id: string }[]
  for (const r of rows) {
    try {
      const status = await settle(container, r.id, await source.get(r.provider_refund_id))
      if (status === "refunded") out.refunded++
      else if (status === "failed") out.failed++
    } catch (e) {
      container.resolve(ContainerRegistrationKeys.LOGGER).error(`Package refund ${r.id}: couldn't ask ${source.provider}: ${(e as Error).message}`)
      break // The provider is down or busy: the next run goes on.
    }
  }
  return out
}
