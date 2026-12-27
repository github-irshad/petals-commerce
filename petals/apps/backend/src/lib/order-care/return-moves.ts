import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { beginReceiveReturnWorkflow, cancelReturnWorkflow, confirmReturnReceiveWorkflow, receiveItemReturnRequestWorkflow } from "@medusajs/medusa/core-flows"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { createMedusaReturn } from "./medusa-return"
import { returnCase, settleCase, type RefundRecord } from "../who-pays"
import { loadPackage } from "./package"
import { issuePackageRefund, MAX_REFUND_ATTEMPTS, refundableLeft, type PackageRefundRow } from "./refunds"
import { canAppeal, historyEntry, returnDue, SHOPPER_CANCELLABLE, teamMoves, unitsInReturns, type ReturnRow, type ReturnStatus, type SellerReturnDecisionType } from "./returns"

/*
 * Moving a return along (#45, lifecycles §6). Each move is checked against
 * the allowed moves, done under a lock per return, and appended to its
 * history. Medusa's own return follows: cancelled / rejected → Medusa
 * return cancelled; received → Medusa receives the items (back in stock at
 * the seller's location, order.return_received email). Accepted or claim
 * raised → the shopper is refunded the returned items' value, less what the
 * order's money rules make them pay for that reason (#267): online to the
 * original payment (idempotent, capped by the package's share), COD to their
 * UPI ID by ops (pending_payout until marked paid). Refunded is set when the
 * money has gone.
 */

/** Emitted when a return is created or moves (data: return_id, order_id = the package, status). */
export const RETURN_STATUS_CHANGED = "sbm.return.status_changed"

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
  await announceReturnStatus(container, row, to)
}

/** Tells listeners (the shopper's order messages, #92) a return moved. Never fails the move. */
async function announceReturnStatus(container: MedusaContainer, row: ReturnRow, to: ReturnStatus) {
  try {
    await container.resolve(Modules.EVENT_BUS).emit({ name: RETURN_STATUS_CHANGED, data: { return_id: row.id, order_id: row.order_id, status: to } })
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Couldn't announce return ${row.id} moving to ${to} (${(e as { name?: string }).name ?? "Error"})`)
  }
}

async function cancelMedusaReturn(container: MedusaContainer, row: ReturnRow) {
  if (!row.medusa_return_id) return
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "return", fields: ["id", "status", "canceled_at"], filters: { id: row.medusa_return_id } })
  const r = data[0] as { status?: string; canceled_at?: unknown } | undefined
  if (!r || r.canceled_at || r.status === "canceled") return
  await cancelReturnWorkflow(container).run({ input: { return_id: row.medusa_return_id } })
}

/** An appeal we allow (#127): the rejection cancelled Medusa's return, so it gets a new one. */
async function reopenMedusaReturn(container: MedusaContainer, row: ReturnRow, by: string) {
  if (!row.medusa_return_id) return
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "return", fields: ["id", "status", "canceled_at"], filters: { id: row.medusa_return_id } })
  const r = data[0] as { status?: string; canceled_at?: unknown } | undefined
  if (r && !r.canceled_at && r.status !== "canceled") return
  const pkg = await loadPackage(container, row.order_id)
  if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
  const id = await createMedusaReturn(container, {
    order_id: row.order_id,
    location_id: pkg.fulfillments.find((f) => f.location_id)?.location_id ?? null,
    by,
    items: (row.items ?? []).map((i) => ({ line_item_id: i.line_item_id, quantity: Number(i.quantity), reason: i.reason })),
  })
  await (container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService).updateReturnRequests({ id: row.id, medusa_return_id: id })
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

/**
 * The refund for an accepted (or claimed) return: one row per return, then sent.
 * - every item value finite and nothing left after the charges (e.g. fully discounted items): nothing is due;
 * - a value that isn't a finite number, or money due but nothing left to refund on the
 *   package: a failed refund row with the reason for the team (never retried by the job),
 *   and the return stays accepted / claim raised, never shown as refunded.
 */
async function refundReturn(container: MedusaContainer, row: ReturnRow, by: string): Promise<{ nothingDue: true } | { nothingDue: false; refund: PackageRefundRow | null }> {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [existing] = (await care.listPackageRefunds({ kind: "return", source_id: row.id }, { take: 1 })) as unknown as { id: string; status: string }[]
  let refundId = existing?.id
  if (!refundId) {
    const pkg = await loadPackage(container, row.order_id)
    if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
    // Each item's value was capped at its line's discounted total when the return was made
    // (returnLineValue); Medusa's line totals drop returned units once received, so they aren't re-read here.
    const paid = returnDue((row.items ?? []).map((i) => i.amount))
    const online = row.refund_method === "original"
    const id = returnCase((row.items ?? []).map((i) => i.reason))
    // The delivery charge is only looked at when everything in the package came back together.
    const whole = pkg.items.every((i) => (row.items ?? []).some((r) => r.line_item_id === i.id && Number(r.quantity) >= i.quantity))
    const { refund: settled } = settleCase(pkg.money, id, { items: paid.value, delivery: whole ? pkg.delivery_paid : 0, online })
    const due = { finite: paid.finite, value: settled.amount }
    if (due.finite && due.value === 0) return { nothingDue: true }
    const left = due.finite ? await refundableLeft(container, pkg) : 0
    const amount = due.finite ? Math.round(Math.min(due.value, left) * 100) / 100 : 0
    const problem = !due.finite
      ? "The return's value couldn't be worked out. Check the items and refund by hand."
      : amount <= 0
        ? `₹${due.value} is due but nothing is left to refund on this package. Check the refunds already made.`
        : null
    const payment = online && !problem ? pkg.payments.find((p) => !/cod/i.test(p.provider_id) && p.captured - p.refunded >= amount - 0.005) : null
    const created = await care.createPackageRefunds({
      order_id: row.order_id,
      order_group_id: row.order_group_id,
      customer_id: row.customer_id,
      kind: "return",
      source_id: row.id,
      method: online ? "original" : "upi",
      amount: problem ? 0 : amount,
      breakdown: (problem ? null : { ...settled, case: id }) satisfies RefundRecord | null,
      currency_code: pkg.currency_code,
      payment_id: payment?.id ?? null,
      status: problem ? "failed" : online ? "pending" : "pending_payout",
      // A problem needs a person: the retry job leaves it alone.
      ...(problem ? { error: problem, attempts: MAX_REFUND_ATTEMPTS } : {}),
      upi_encrypted: online ? null : row.upi_encrypted,
      upi_last4: online ? null : row.upi_last4,
    })
    if (problem) return { nothingDue: false, refund: created as unknown as PackageRefundRow }
    refundId = created.id
  }
  return { nothingDue: false, refund: await issuePackageRefund(container, refundId, { createdBy: by }) }
}

/** The team moves a return (admin). */
export async function teamMoveReturn(container: MedusaContainer, id: string, to: ReturnStatus, userId: string, note?: string) {
  return container.resolve(Modules.LOCKING).execute(`return:${id}`, async () => {
    const row = await getReturn(container, id)
    if (!teamMoves(row).includes(to)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `A return that is ${row.status.replace(/_/g, " ")} can't move to ${to.replace(/_/g, " ")}.`)
    if (to === "cancelled" || to === "rejected" || to === "closed") await cancelMedusaReturn(container, row)
    if (to === "approved") await reopenMedusaReturn(container, row, userId)
    if (to === "received") await receiveMedusaReturn(container, row, userId)
    await setStatus(container, row, to, userId, note)
    if (to === "accepted" || to === "claim_raised") {
      const out = await refundReturn(container, { ...row, status: to }, userId)
      const refund = out.nothingDue ? null : out.refund
      // Refunded only when nothing was due, or the money has gone.
      const done = out.nothingDue || refund?.status === "refunded"
      if (done) await setStatus(container, { ...row, status: to, history: [...(row.history ?? []), historyEntry(to, userId)] }, "refunded", "system")
      return { status: done ? "refunded" : to, refund: refund ? { id: refund.id, status: refund.status, error: refund.error ?? null } : null }
    }
    return { status: to, refund: null }
  }, { timeout: 30 })
}

/**
 * The seller answers a return on their own order (#127). Approved: on to
 * pickup. Rejected: our team takes a second look before anything is final,
 * so the return goes straight on to team review with the seller's reason.
 */
export async function sellerDecideReturn(container: MedusaContainer, id: string, sellerId: string, userId: string, input: SellerReturnDecisionType, now = new Date()) {
  return container.resolve(Modules.LOCKING).execute(`return:${id}`, async () => {
    const row = await getReturn(container, id).catch(() => null)
    // Ownership: another seller's return is "not found".
    if (!row || !sellerId || row.seller_id !== sellerId) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Return not found.")
    if (row.status !== "requested") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, row.status === "team_review" ? "Our team is looking at this return now, so you can't answer it here." : "This return has already been answered.")
    if (row.reply_by && new Date(row.reply_by) <= now) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The time to reply has passed. Our team will decide this return.")
    const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
    const rejected = input.decision === "reject"
    const to: ReturnStatus = rejected ? "team_review" : "approved"
    await care.updateReturnRequests({
      id: row.id,
      status: to,
      seller_decision: rejected ? "rejected" : "approved",
      seller_note: rejected ? input.note : null,
      seller_decided_at: now,
      history: [...(row.history ?? []), ...(rejected ? [historyEntry("rejected", userId), historyEntry("team_review", "rule")] : [historyEntry("approved", userId)])] as never,
    })
    await announceReturnStatus(container, row, to)
    return { status: to }
  }, { timeout: 30 })
}

/** Returns their seller didn't answer in time go to our team (#127). Checked again under the lock, so a last-minute answer stands. */
export async function escalateUnansweredReturns(container: MedusaContainer, now = new Date()) {
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const due = await care.listReturnRequests({ status: "requested", reply_by: { $lte: now } } as never, { select: ["id"], order: { reply_by: "ASC" }, take: 100 })
  let escalated = 0
  let failed = 0
  for (const { id } of due) {
    try {
      await container.resolve(Modules.LOCKING).execute(`return:${id}`, async () => {
        const row = await getReturn(container, id)
        if (row.status !== "requested") return
        await setStatus(container, row, "team_review", "system")
        escalated++
      }, { timeout: 30 })
    } catch (e) {
      failed++
      container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Return ${id} not sent to team review: ${(e as Error).message}`)
    }
  }
  return { escalated, failed }
}

/** The shopper asks us, once, to look again at a rejected return (#127, lifecycles §6). */
export async function shopperAppealReturn(container: MedusaContainer, id: string, customerId: string, note: string, now = new Date()) {
  const own = async () => {
    const row = await getReturn(container, id).catch(() => null)
    if (!row || !customerId || row.customer_id !== customerId) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Return not found.")
    return row
  }
  const pkg = await loadPackage(container, (await own()).order_id)
  if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Return not found.")
  const locking = container.resolve(Modules.LOCKING)
  // The bag's lock first, as when a return is made: a new return can't start at the same moment.
  return locking.execute(pkg.cart_id, () => locking.execute(`return:${id}`, async () => {
    const row = await own()
    if (!canAppeal(row, now)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, row.appealed_at ? "We've already looked at this return again." : "This return can't be reviewed again.")
    const { used, open } = await unitsInReturns(container, row.order_id)
    const fits = (row.items ?? []).every((i) => Number(i.quantity) + (used.get(i.line_item_id) ?? 0) <= (pkg.items.find((p) => p.id === i.line_item_id)?.quantity ?? 0))
    if (open.length || !fits) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "There's a newer return for this package.")
    const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
    await care.updateReturnRequests({ id: row.id, status: "team_review", appeal_note: note, appealed_at: now, history: [...(row.history ?? []), historyEntry("team_review", "shopper")] as never })
    await announceReturnStatus(container, row, "team_review")
    return { status: "team_review" as const }
  }, { timeout: 30 }), { timeout: 30 })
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
