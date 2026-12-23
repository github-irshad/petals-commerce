import type { MedusaContainer } from "@medusajs/framework/types"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { CANCEL_REASON_LABEL } from "./cancel"

/*
 * Cancellations and refunds in the shopper's data download and account
 * erasure (#39, DPDP). Decided: erasure is refused while a cancellation is
 * waiting for the team or a package refund isn't settled (like orders in
 * progress), so a refund is never left without the account it belongs to.
 * Once settled, the financial record stays (refunds are GST/accounting
 * records) but loses the customer id, the shopper's free text and their
 * actor id; the encrypted UPI ID is removed.
 */

const OPEN_REFUND = ["pending", "processing", "failed", "pending_payout"]

/** Something still waiting: blocks erasure. */
export async function careInProgress(container: MedusaContainer, customerId: string) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [requests, refunds] = await Promise.all([
    care.listPackageCancellations({ customer_id: customerId, status: "requested" }, { select: ["id"], take: 1 }),
    care.listPackageRefunds({ customer_id: customerId, status: OPEN_REFUND } as never, { select: ["id"], take: 1 }),
  ])
  return requests.length > 0 || refunds.length > 0
}

export async function exportShopperCare(container: MedusaContainer, customerId: string) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [cancellations, refunds] = await Promise.all([
    care.listPackageCancellations({ customer_id: customerId }, { select: ["order_id", "status", "reason", "note", "requested_by", "decision_note", "created_at", "decided_at"], order: { created_at: "DESC" } }),
    care.listPackageRefunds({ customer_id: customerId }, { select: ["order_id", "kind", "method", "amount", "currency_code", "status", "upi_last4", "refunded_at", "created_at"], order: { created_at: "DESC" } }),
  ])
  return {
    cancellations: cancellations.map((c) => ({ ...c, reason: CANCEL_REASON_LABEL[c.reason] ?? c.reason })),
    refunds: refunds.map((r) => ({ ...r, amount: Number(r.amount) })),
  }
}

export async function eraseShopperCare(container: MedusaContainer, customerId: string) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const cancellations = await care.listPackageCancellations({ customer_id: customerId }, { select: ["id", "requested_by"] })
  if (cancellations.length) {
    await care.updatePackageCancellations(
      cancellations.map((c) => ({ id: c.id, customer_id: null, note: null, ...(c.requested_by === "shopper" ? { actor_id: null } : {}) }))
    )
  }
  const refunds = await care.listPackageRefunds({ customer_id: customerId }, { select: ["id"] })
  if (refunds.length) await care.updatePackageRefunds(refunds.map((r) => ({ id: r.id, customer_id: null, upi_encrypted: null })))
}
