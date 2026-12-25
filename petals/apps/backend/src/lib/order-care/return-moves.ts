import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { beginReceiveReturnWorkflow, cancelReturnWorkflow, confirmReturnReceiveWorkflow, receiveItemReturnRequestWorkflow } from "@medusajs/medusa/core-flows"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { loadPackage } from "./package"
import { issuePackageRefund, refundableLeft } from "./refunds"
import { canTeamMove, historyEntry, SHOPPER_CANCELLABLE, type ReturnRow, type ReturnStatus } from "./returns"

/*
 * Moving a return along (#45, lifecycles §6). Each move is checked against
 * the allowed moves, done under a lock per return, and appended to its
 * history. Medusa's own return follows: cancelled / rejected → Medusa
 * return cancelled; received → Medusa receives the items (back in stock at
 * the seller's location, order.return_received email). Accepted or claim
 * raised → the shopper is refunded the returned items' value: online to the
 * original payment (idempotent, capped by the package's share), COD to their
 * UPI ID by ops (pending_payout until marked paid). Refunded is set when the
 * money has gone.
 */

async function getReturn(container: MedusaContainer, id: string) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [row] = (await care.listReturnRequests({ id }, { relations: ["items"], take: 1 })) as unknown as ReturnRow[]
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Return not found.")
  return row
}

async function setStatus(container: MedusaContainer, row: ReturnRow, to: ReturnStatus, by: string, note?: string | null) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const history = [...(row.history ?? []), historyEntry(to, by)]
  await care.updateReturnRequests({ id: row.id, status: to, history: history as never, ...(note ? { decision_note: note } : {}) })
}

async function cancelMedusaReturn(container: MedusaContainer, row: ReturnRow) {
  if (!row.medusa_return_id) return
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "return", fields: ["id", "status", "canceled_at"], filters: { id: row.medusa_return_id } })
  const r = data[0] as { status?: string; canceled_at?: unknown } | undefined
  if (!r || r.canceled_at || r.status === "canceled") return
  await cancelReturnWorkflow(container).run({ input: { return_id: row.medusa_return_id } })
}

async function receiveMedusaReturn(container: MedusaContainer, row: ReturnRow, by: string) {
  if (!row.medusa_return_id) return
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "return", fields: ["id", "status", "items.item_id", "items.quantity"], filters: { id: row.medusa_return_id } })
  const r = data[0] as { status?: string; items?: { item_id: string; quantity: unknown }[] } | undefined
  if (!r || r.status === "received") return
  await beginReceiveReturnWorkflow(container).run({ input: { return_id: row.medusa_return_id, created_by: by } })
  await receiveItemReturnRequestWorkflow(container).run({ input: { return_id: row.medusa_return_id, items: (row.items ?? []).map((i) => ({ id: i.line_item_id, quantity: Number(i.quantity) })) } })
  await confirmReturnReceiveWorkflow(container).run({ input: { return_id: row.medusa_return_id } })
}

/** The refund for an accepted (or claimed) return: one row per return, then sent. */
async function refundReturn(container: MedusaContainer, row: ReturnRow, by: string) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [existing] = (await care.listPackageRefunds({ kind: "return", source_id: row.id }, { take: 1 })) as unknown as { id: string; status: string }[]
  let refundId = existing?.id
  if (!refundId) {
    const pkg = await loadPackage(container, row.order_id)
    if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
    // Each item's value was capped at its line's discounted total when the return was made
    // (returnLineValue); Medusa's line totals drop returned units once received, so they aren't re-read here.
    const value = (row.items ?? []).reduce((a, i) => a + Math.max(0, Number(i.amount) || 0), 0)
    const left = await refundableLeft(container, pkg)
    const amount = Math.round(Math.min(value, left) * 100) / 100
    if (amount <= 0) return null
    const online = row.refund_method === "original"
    const payment = online ? pkg.payments.find((p) => !/cod/i.test(p.provider_id) && p.captured - p.refunded >= amount - 0.005) : null
    const created = await care.createPackageRefunds({
      order_id: row.order_id,
      order_group_id: row.order_group_id,
      customer_id: row.customer_id,
      kind: "return",
      source_id: row.id,
      method: online ? "original" : "upi",
      amount,
      currency_code: pkg.currency_code,
      payment_id: payment?.id ?? null,
      status: online ? "pending" : "pending_payout",
      upi_encrypted: online ? null : row.upi_encrypted,
      upi_last4: online ? null : row.upi_last4,
    })
    refundId = created.id
  }
  return issuePackageRefund(container, refundId, { createdBy: by })
}

/** The team moves a return (admin). */
export async function teamMoveReturn(container: MedusaContainer, id: string, to: ReturnStatus, userId: string, note?: string) {
  return container.resolve(Modules.LOCKING).execute(`return:${id}`, async () => {
    const row = await getReturn(container, id)
    if (!canTeamMove(row.status, to)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `A return that is ${row.status.replace(/_/g, " ")} can't move to ${to.replace(/_/g, " ")}.`)
    if (to === "cancelled" || to === "rejected") await cancelMedusaReturn(container, row)
    if (to === "received") await receiveMedusaReturn(container, row, userId)
    await setStatus(container, row, to, userId, note)
    if (to === "accepted" || to === "claim_raised") {
      const refund = await refundReturn(container, { ...row, status: to }, userId)
      // Nothing to refund (a fully discounted item): done as it stands.
      if (!refund || refund.status === "refunded") await setStatus(container, { ...row, status: to, history: [...(row.history ?? []), historyEntry(to, userId)] }, "refunded", "system")
      return { status: !refund || refund.status === "refunded" ? "refunded" : to, refund: refund ? { id: refund.id, status: refund.status } : null }
    }
    return { status: to, refund: null }
  }, { timeout: 30 })
}

/** The shopper cancels their own return before pickup. */
export async function shopperCancelReturn(container: MedusaContainer, id: string, customerId: string) {
  return container.resolve(Modules.LOCKING).execute(`return:${id}`, async () => {
    const row = await getReturn(container, id).catch(() => null)
    // Ownership: someone else's return is "not found".
    if (!row || !customerId || row.customer_id !== customerId) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Return not found.")
    if (!SHOPPER_CANCELLABLE.includes(row.status)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, row.status === "cancelled" ? "This return is already cancelled." : "The courier has picked it up, so this return can't be cancelled now.")
    await cancelMedusaReturn(container, row)
    await setStatus(container, row, "cancelled", "shopper")
    return { status: "cancelled" as const }
  }, { timeout: 30 })
}

/** A return's refund went through (online refund confirmed, or ops paid the UPI payout). */
export async function markReturnRefunded(container: MedusaContainer, returnId: string) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [row] = (await care.listReturnRequests({ id: returnId }, { take: 1 })) as unknown as ReturnRow[]
  if (!row || (row.status !== "accepted" && row.status !== "claim_raised")) return
  await setStatus(container, row, "refunded", "system")
}
