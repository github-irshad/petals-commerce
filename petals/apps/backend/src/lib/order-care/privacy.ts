import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { CANCEL_REASON_LABEL } from "./cancel"
import { getPrivateStorage, type PrivateStorage } from "../private-storage"
import { OPEN_RETURN, RETURN_LABEL, RETURN_REASONS, type ReturnRow } from "./returns"

/*
 * Cancellations and refunds in the shopper's data download and account
 * erasure (#39, DPDP). Decided: erasure is refused while a cancellation is
 * waiting for the team or a package refund isn't settled (like orders in
 * progress), so a refund is never left without the account it belongs to.
 * Once settled, the financial record stays (refunds are GST/accounting
 * records) but loses the customer id, the shopper's free text and their
 * actor id; the encrypted UPI ID is removed. Returns (#45) the same: an
 * open return blocks erasure; afterwards the return keeps its items and
 * amounts but loses the pickup address, notes and UPI ID, and its photos are
 * deleted from storage. The courier cost of a refused order (#271) never blocks
 * erasure: what is still owed is waived.
 */

const OPEN_REFUND = ["pending", "processing", "failed", "pending_payout"]

/** Something still waiting: blocks erasure. */
export async function careInProgress(container: MedusaContainer, customerId: string) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [requests, refunds, returns] = await Promise.all([
    care.listPackageCancellations({ customer_id: customerId, status: "requested" }, { select: ["id"], take: 1 }),
    care.listPackageRefunds({ customer_id: customerId, status: OPEN_REFUND } as never, { select: ["id"], take: 1 }),
    care.listReturnRequests({ customer_id: customerId, status: OPEN_RETURN } as never, { select: ["id"], take: 1 }),
  ])
  return requests.length > 0 || refunds.length > 0 || returns.length > 0
}

export async function exportShopperCare(container: MedusaContainer, customerId: string) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [cancellations, refunds, refusals] = await Promise.all([
    care.listPackageCancellations({ customer_id: customerId }, { select: ["order_id", "status", "reason", "note", "requested_by", "decision_note", "created_at", "decided_at"], order: { created_at: "DESC" } }),
    care.listPackageRefunds({ customer_id: customerId }, { select: ["order_id", "kind", "method", "amount", "currency_code", "status", "upi_last4", "refunded_at", "created_at"], order: { created_at: "DESC" } }),
    care.listRefusalCharges({ customer_id: customerId }, { select: ["order_number", "amount", "status", "paid_at", "created_at"], order: { created_at: "DESC" } }),
  ])
  const returns = (await care.listReturnRequests({ customer_id: customerId }, { relations: ["items"], order: { created_at: "DESC" } })) as unknown as ReturnRow[]
  const photos = returns.length ? await care.listReturnPhotos({ return_request_id: returns.map((r) => r.id) }, { select: ["return_request_id"] }) : []
  return {
    // The team's and sellers' notes are internal (#113): only what the shopper wrote is theirs.
    cancellations: cancellations.map((c) => ({ ...c, note: c.requested_by === "shopper" ? c.note : null, reason: CANCEL_REASON_LABEL[c.reason] ?? c.reason })),
    refunds: refunds.map((r) => ({ ...r, amount: Number(r.amount) })),
    refused_orders: refusals.map((r) => ({ order_number: r.order_number, courier_cost: Number(r.amount), status: r.status, paid_at: r.paid_at, created_at: r.created_at })),
    returns: returns.map((r) => ({
      order_id: r.order_id,
      status: RETURN_LABEL[r.status],
      requested_at: r.created_at,
      pickup_address: r.pickup_address,
      refund_to: r.refund_method === "upi" ? (r.upi_last4 ? `UPI ending ${r.upi_last4}` : "UPI") : "Original payment method",
      items: (r.items ?? []).map((i) => ({ quantity: Number(i.quantity), reason: RETURN_REASONS[i.reason as keyof typeof RETURN_REASONS] ?? i.reason, note: i.note, amount: Number(i.amount) })),
      asked_us_to_review: (r as { appeal_note?: string | null }).appeal_note ?? null,
      photos: photos.filter((p) => p.return_request_id === r.id).length,
    })),
  }
}

export async function eraseShopperCare(container: MedusaContainer, customerId: string, storage: PrivateStorage = getPrivateStorage()) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const returns = (await care.listReturnRequests({ customer_id: customerId }, { relations: ["items"] })) as unknown as ReturnRow[]
  if (returns.length) {
    await care.updateReturnRequests(returns.map((r) => ({ id: r.id, customer_id: null, pickup_address: null, upi_encrypted: null, appeal_note: null })))
    const items = returns.flatMap((r) => (r.items ?? []).filter((i) => i.note))
    if (items.length) await care.updateReturnItems(items.map((i) => ({ id: i.id, note: null })))
  }
  // Every photo they uploaded, attached or not. A row goes only once its file is gone; if any file
  // couldn't be deleted the step fails (after the rest is done) so the erasure is retried.
  const photos = await care.listReturnPhotos({ customer_id: customerId }, { select: ["id", "file_key"] })
  const failed = await deletePhotos(care, photos, storage)
  const cancellations = await care.listPackageCancellations({ customer_id: customerId }, { select: ["id", "requested_by"] })
  if (cancellations.length) {
    await care.updatePackageCancellations(
      cancellations.map((c) => ({ id: c.id, customer_id: null, note: null, ...(c.requested_by === "shopper" ? { actor_id: null } : {}) }))
    )
  }
  const refunds = await care.listPackageRefunds({ customer_id: customerId }, { select: ["id"] })
  if (refunds.length) await care.updatePackageRefunds(refunds.map((r) => ({ id: r.id, customer_id: null, upi_encrypted: null })))
  const refusals = await care.listRefusalCharges({ customer_id: customerId }, { select: ["id", "status"] })
  if (refusals.length) await care.updateRefusalCharges(refusals.map((r) => ({ id: r.id, customer_id: null, ...(r.status === "owed" ? { status: "waived" as const, note: "Account deleted" } : {}) })))
  if (failed) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `${failed} return photo(s) couldn't be deleted yet. Please try again.`)
}

/** Deletes each photo's file, then its row; a photo whose file couldn't be deleted keeps its row. Returns how many failed. */
export async function deletePhotos(care: OrderCareModuleService, photos: { id: string; file_key: string }[], storage: PrivateStorage) {
  let failed = 0
  for (const p of photos) {
    try {
      await storage.delete(p.file_key)
    } catch {
      failed++
      continue
    }
    await care.deleteReturnPhotos([p.id])
  }
  return failed
}
