import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { announceRefund } from "./audit/context"
import { PAYMENT_CHECK_MODULE } from "../modules/payment-check"
import type PaymentCheckModuleService from "../modules/payment-check/service"
import { dueForCheck, MAX_CHECKS, REFUND_FAILED_AT_PROVIDER, refundKey, rowOfKey, type ProviderRefund, type RefundStatusSource } from "./refund-status"

/*
 * Paid, but the payment has no order (#208, lifecycles §5). The 5-minute
 * payment check (#42, payment-reconcile.ts) only looks at each bag's
 * CURRENT payment. If a shopper pays and the bag then changes before the
 * order is placed (a second tab, a dropped connection), checkout makes a
 * new provider order for the new total and the paid one is no longer on
 * any bag: no order, no refund. This asks the provider for its recent
 * captured payments and refunds, in full and once, every one that is ours
 * and has no order.
 *
 * A payment is left alone when:
 * - it belongs to an order (a Medusa payment for it is on an order's
 *   payment collection);
 * - it is still the open bag's current payment: the #42 check places that
 *   order or refunds it, so the two never race;
 * - it isn't ours (its provider order names none of our payment sessions,
 *   e.g. a payment link made in the provider's dashboard);
 * - it is newer than `quietMinutes`, so checkouts in flight aren't touched.
 *
 * Never twice: a row in `orphan_payment_refund` (unique per provider
 * payment) is written before the refund is asked for, the refund carries
 * that row's key (refund-status.ts) as its receipt, and only what is still
 * unrefunded is sent. A refund the provider accepted but hasn't paid yet
 * stays "pending" (on the way) until its message or the slow check says so
 * (EC-297); one that then fails is sent again with a new key.
 */

/** GET /admin/v1/payment-checks/refunds query. */
export const ListOrphanRefunds = z
  .object({
    status: z.enum(["pending", "refunded", "failed"]).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

export type ProviderPayment ={ id: string; orderId: string; amount: number; refunded: number; currency: string }

/** One payment provider's side of the check (ADR-003: one per provider). */
export type PaymentWithoutOrderSource = {
  provider: string
  /** Medusa payment provider id, e.g. pp_razorpay_razorpay. */
  providerId: string
  /** Captured payments created in [from, to]. `complete` is false when there were more than one run reads. */
  listCaptured(from: Date, to: Date): Promise<{ payments: ProviderPayment[]; complete: boolean }>
  /** Provider orders with a payment that went through (captured or authorised) created in [from, to], from one list. */
  listPaidOrders(from: Date, to: Date): Promise<{ orderIds: Set<string>; complete: boolean }>
  /** Whether we still have the payment's money, all of it (captured or authorised, nothing refunded). */
  isHeld(paymentId: string): Promise<boolean>
  /** Our payment session the provider order was made for, or null if it isn't one of ours. */
  sessionOf(providerOrderId: string): Promise<string | null>
  /** The provider payment id kept on a Medusa payment's data. */
  paymentIdOf(data: Record<string, unknown> | null | undefined): string | undefined
  /** The provider order id kept on a payment session's data. */
  orderIdOf(data: Record<string, unknown> | null | undefined): string | undefined
  refund(paymentId: string, amount: number, notes: Record<string, string>, receipt: string): Promise<ProviderRefund>
  /** The refund made with this receipt on the payment, if there is one. */
  findRefund(paymentId: string, receipt: string): Promise<ProviderRefund | null>
}

type Options = { quietMinutes?: number; lookbackDays?: number; now?: Date; maxAttempts?: number; maxRefundsPerRun?: number }
/** `sent`: accepted by the provider, not paid out yet. */
export type OrphanResult = { refunded: number; failed: number; deferred: number; sent?: number }

const PAGE = 500
/** A "pending" row younger than this belongs to a run that may still be going. */
const IN_FLIGHT_MS = 15 * 60_000

type Row = { id: string; status: "pending" | "refunded" | "failed"; attempts: number; rounds: number; provider_payment_id: string; provider_refund_id: string | null; amount: number; currency: string; updated_at: string | Date }

export async function refundPaymentsWithoutOrder(container: MedusaContainer, source: PaymentWithoutOrderSource, { quietMinutes = 30, lookbackDays = 3, now = new Date(), maxAttempts = 5, maxRefundsPerRun = 20 }: Options = {}): Promise<OrphanResult> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const locking = container.resolve(Modules.LOCKING)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const checks: PaymentCheckModuleService = container.resolve(PAYMENT_CHECK_MODULE)
  const since = new Date(now.getTime() - lookbackDays * 86_400_000)
  const quietBefore = new Date(now.getTime() - quietMinutes * 60_000)
  const result: OrphanResult = { refunded: 0, failed: 0, deferred: 0 }

  const { payments, complete } = await source.listCaptured(since, quietBefore)
  if (!complete) logger.error(`Payment check (${source.provider}): more captured payments than one run reads; the oldest wait for the next run.`)
  const open = payments.filter((p) => p.amount - p.refunded > 0)
  if (!open.length) return result

  // Provider payments that are on an order.
  const onCollection = new Map<string, string>()
  for (let skip = 0; ; skip += PAGE) {
    const { data } = await query.graph({
      entity: "payment",
      fields: ["id", "data", "payment_collection_id"],
      filters: { provider_id: source.providerId, created_at: { $gte: new Date(since.getTime() - 86_400_000) } },
      pagination: { take: PAGE, skip, order: { created_at: "ASC" } },
    })
    for (const p of data as { data?: Record<string, unknown> | null; payment_collection_id: string }[]) {
      const pid = source.paymentIdOf(p.data)
      if (pid) onCollection.set(pid, p.payment_collection_id)
    }
    if (data.length < PAGE) break
  }
  const collections = [...new Set([...onCollection.values()])]
  const ordered = new Set<string>()
  if (collections.length) {
    const { data } = await query.graph({ entity: "order_payment_collection", fields: ["payment_collection_id"], filters: { payment_collection_id: collections } })
    for (const l of data as { payment_collection_id: string }[]) ordered.add(l.payment_collection_id)
  }

  for (const p of open) {
    const collection = onCollection.get(p.id)
    if (collection && ordered.has(collection)) continue

    let sessionId: string | null
    try {
      sessionId = await source.sessionOf(p.orderId)
    } catch (e) {
      logger.error(`Payment check (${source.provider}): couldn't read order ${p.orderId}: ${(e as Error).message}`)
      continue
    }
    if (!sessionId) continue // not made by this shop's checkout
    if (result.refunded + result.failed + (result.sent ?? 0) >= maxRefundsPerRun) {
      logger.error(`Payment check (${source.provider}): more than ${maxRefundsPerRun} payments to refund in one run; stopped. Check the Payment refunds page.`)
      break
    }

    // Which bag the session belonged to, if Medusa still has it (replaced sessions are hard-deleted).
    const sid = sessionId
    const first = await sessionRow(query, sid)
    const cartId = first ? (((await query.graph({ entity: "cart_payment_collection", fields: ["cart_id"], filters: { payment_collection_id: first.payment_collection_id } })).data[0] as { cart_id?: string } | undefined)?.cart_id ?? null) : null

    // Decide and refund under the bag's lock (the one Medusa's cart completion takes), from a fresh read.
    const decideAndRefund = async (): Promise<{ outcome: "refunded" | "sent" | "failed" | "skipped" | "deferred"; reason?: string }> => {
      const session = await sessionRow(query, sid)
      const collectionNow = collection ?? session?.payment_collection_id
      const [pays, ordered] = collectionNow ? await Promise.all([paymentsOn(query, collectionNow, source.providerId), orderLinked(query, collectionNow)]) : [[], false]
      const payIds = pays.map((x) => source.paymentIdOf(x.data))
      // On an order now (placed with this very payment since the run started): nothing to do.
      if (ordered && payIds.includes(p.id)) return { outcome: "skipped" }
      let cartHasOrder = false
      if (cartId) {
        const [{ data: carts }, { data: orders }] = await Promise.all([
          query.graph({ entity: "cart", fields: ["id", "completed_at"], filters: { id: cartId } }),
          query.graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } }),
        ])
        cartHasOrder = orders.length > 0 || !!(carts[0] as { completed_at?: unknown } | undefined)?.completed_at
        const current = !!session && !session.deleted_at && source.orderIdOf(session.data) === p.orderId
        // Still the bag's own payment: the #42 check places that order or refunds it.
        if (current && !cartHasOrder && carts.length) return { outcome: "deferred" }
        // The bag has an order: refund only when it is provably paid with a different payment.
        if (current && cartHasOrder && !(ordered && payIds.some((id) => id && id !== p.id))) return { outcome: "deferred" }
      }
      const reason = collection
        ? "Paid, but the order couldn't be placed and the payment wasn't refunded."
        : cartHasOrder
          ? "Paid, but the bag's order was placed with a different payment."
          : session && !session.deleted_at
            ? "Paid, then the bag changed before the order was placed."
            : "Paid, but the bag's payment was removed before an order was placed."
      return { outcome: await refundOnce(checks, source, p, { sessionId: sid, cartId, reason, maxAttempts, now }), reason }
    }
    const { outcome, reason } = cartId ? await locking.execute(cartId, decideAndRefund, { timeout: 30 }) : await decideAndRefund()
    if (outcome === "deferred") {
      result.deferred++
      continue
    }
    if (outcome === "refunded") {
      result.refunded++
      await announceOrphanRefund(container, source.provider, { provider_payment_id: p.id, amount: p.amount - p.refunded, currency: p.currency })
    }
    if (outcome === "sent") result.sent = (result.sent ?? 0) + 1
    if (outcome === "failed") {
      result.failed++
    }
    if (outcome !== "skipped") {
      const msg = `Payment check (${source.provider}): payment ${p.id} (₹${((p.amount - p.refunded) / 100).toFixed(2)}) had no order. ${reason} Refund ${outcome}.`
      if (outcome === "refunded" || outcome === "sent") logger.warn(msg)
      else logger.error(msg)
    }
  }
  return result
}

const announceOrphanRefund = (container: MedusaContainer, provider: string, row: Pick<Row, "provider_payment_id" | "amount" | "currency">) =>
  announceRefund(container, { key: `${provider}:${row.provider_payment_id}`, entity_type: "provider_payment", entity_id: row.provider_payment_id, after: { amount: Number(row.amount) / 100, currency_code: String(row.currency ?? "inr").toLowerCase(), provider, for: "payment without an order" } })

type SessionRow = { data?: Record<string, unknown> | null; payment_collection_id: string; deleted_at?: unknown }

async function sessionRow(query: unknown, id: string): Promise<SessionRow | undefined> {
  const q = query as { graph: (i: Record<string, unknown>) => Promise<{ data: unknown[] }> }
  const { data } = await q.graph({ entity: "payment_session", fields: ["id", "data", "payment_collection_id", "deleted_at"], filters: { id }, withDeleted: true })
  return data[0] as SessionRow | undefined
}
async function paymentsOn(query: unknown, collectionId: string, providerId: string) {
  const q = query as { graph: (i: Record<string, unknown>) => Promise<{ data: unknown[] }> }
  const { data } = await q.graph({ entity: "payment", fields: ["data"], filters: { payment_collection_id: collectionId, provider_id: providerId } })
  return data as { data?: Record<string, unknown> | null }[]
}
async function orderLinked(query: unknown, collectionId: string) {
  const q = query as { graph: (i: Record<string, unknown>) => Promise<{ data: unknown[] }> }
  const { data } = await q.graph({ entity: "order_payment_collection", fields: ["order_id"], filters: { payment_collection_id: collectionId } })
  return data.length > 0
}

async function refundOnce(
  checks: PaymentCheckModuleService,
  source: PaymentWithoutOrderSource,
  p: ProviderPayment,
  ctx: { sessionId: string; cartId: string | null; reason: string; maxAttempts: number; now: Date }
): Promise<"refunded" | "sent" | "failed" | "skipped"> {
  const amount = p.amount - p.refunded
  let row: Row
  try {
    row = (await checks.createOrphanPaymentRefunds({
      provider: source.provider,
      provider_payment_id: p.id,
      provider_order_id: p.orderId,
      payment_session_id: ctx.sessionId,
      cart_id: ctx.cartId,
      amount,
      currency: p.currency,
      reason: ctx.reason,
      status: "pending",
      attempts: 0,
    })) as unknown as Row
  } catch {
    // Already known (unique per provider payment): retry only a failed one, or one whose run died.
    const [existing] = (await checks.listOrphanPaymentRefunds({ provider: source.provider, provider_payment_id: p.id }, { take: 1 })) as unknown as Row[]
    if (!existing || existing.status === "refunded" || existing.attempts >= ctx.maxAttempts) return "skipped"
    if (existing.status === "pending" && existing.provider_refund_id) return "skipped" // on its way
    if (existing.status === "pending" && ctx.now.getTime() - new Date(existing.updated_at).getTime() < IN_FLIGHT_MS) return "skipped"
    row = existing
  }
  return send(checks, source, row, amount)
}

/** Sends a row's refund. Never throws: a failure is kept on the row for the next run. */
async function send(checks: PaymentCheckModuleService, source: PaymentWithoutOrderSource, row: Row, amount: number): Promise<"refunded" | "sent" | "failed"> {
  let rounds = row.rounds
  await checks.updateOrphanPaymentRefunds({ id: row.id, status: "pending", attempts: row.attempts + 1, amount })
  try {
    // A retry: the last try may have gone through with its answer lost.
    let refund = row.attempts > 0 ? await source.findRefund(row.provider_payment_id, refundKey(row.id, rounds)) : null
    if (refund?.status === "failed") {
      rounds++
      refund = null
    }
    refund ??= await source.refund(row.provider_payment_id, amount, { reason: "payment_without_order", check_id: row.id }, refundKey(row.id, rounds))
    const paid = refund.status === "processed"
    await checks.updateOrphanPaymentRefunds({ id: row.id, status: paid ? "refunded" : "pending", rounds, provider_refund_id: refund.id, provider_checked_at: refund.status === "failed" ? null : new Date(), error: null })
    return paid ? "refunded" : "sent"
  } catch (e) {
    await checks.updateOrphanPaymentRefunds({ id: row.id, status: "failed", rounds, error: String((e as Error).message ?? e).slice(0, 500) })
    return "failed"
  }
}

/** The provider's word on one refund (EC-297). Can be repeated; changes only the refund the row is waiting for. */
async function settle(container: MedusaContainer, provider: string, rowId: string, refund: ProviderRefund): Promise<Row["status"] | null> {
  const checks: PaymentCheckModuleService = container.resolve(PAYMENT_CHECK_MODULE)
  return container.resolve(Modules.LOCKING).execute(`orphan-refund:${rowId}`, async () => {
    const [row] = (await checks.listOrphanPaymentRefunds({ id: rowId }, { take: 1 })) as unknown as Row[]
    if (!row || row.provider_refund_id !== refund.id || row.status === "failed") return row?.status ?? null
    if (refund.status === "pending") {
      await checks.updateOrphanPaymentRefunds({ id: row.id, provider_checked_at: new Date() })
      return row.status
    }
    if (refund.status === "processed") {
      if (row.status === "refunded") return row.status
      await checks.updateOrphanPaymentRefunds({ id: row.id, status: "refunded", error: null })
      await announceOrphanRefund(container, provider, row)
      return "refunded"
    }
    await checks.updateOrphanPaymentRefunds({ id: row.id, status: "failed", rounds: row.rounds + 1, provider_refund_id: null, provider_checked_at: null, error: REFUND_FAILED_AT_PROVIDER })
    container.resolve(ContainerRegistrationKeys.LOGGER).error(`Payment check (${provider}): refund ${refund.id} of payment ${row.provider_payment_id} was accepted, then failed.`)
    return "failed"
  }, { timeout: 30 })
}

/** From the provider's message. False when the refund isn't one of these. */
export async function settleOrphanFromProvider(container: MedusaContainer, source: RefundStatusSource, named: ProviderRefund): Promise<boolean> {
  const checks: PaymentCheckModuleService = container.resolve(PAYMENT_CHECK_MODULE)
  const id = named.receipt ? rowOfKey(named.receipt) : null
  const [row] = await checks.listOrphanPaymentRefunds({ provider: source.provider, $or: [{ provider_refund_id: named.id }, ...(id ? [{ id }] : [])] } as never, { select: ["id"], take: 1 })
  if (!row) return false
  await settle(container, source.provider, row.id, await source.get(named.id))
  return true
}

/**
 * Job: asks about refunds still on the way, in case the provider's message
 * was lost, and sends again the ones that failed after they were accepted.
 * Those can fail days later, when the main check no longer looks at the
 * payment.
 */
export async function checkOrphanRefunds(container: MedusaContainer, source: PaymentWithoutOrderSource, status: RefundStatusSource, { now = new Date(), maxAttempts = 5 } = {}) {
  const checks: PaymentCheckModuleService = container.resolve(PAYMENT_CHECK_MODULE)
  const out = { refunded: 0, failed: 0, sent: 0 }
  const waiting = (await checks.listOrphanPaymentRefunds({ provider: source.provider, status: "pending", ...dueForCheck(now) } as never, { order: { provider_checked_at: "ASC" }, take: MAX_CHECKS } as never)) as unknown as Row[]
  for (const r of waiting) {
    try {
      const now = await settle(container, source.provider, r.id, await status.get(r.provider_refund_id!))
      if (now === "refunded" || now === "failed") out[now]++
    } catch (e) {
      container.resolve(ContainerRegistrationKeys.LOGGER).error(`Payment check (${source.provider}): couldn't ask about refund ${r.provider_refund_id}: ${(e as Error).message}`)
      break // The provider is down or busy: the next run goes on.
    }
  }
  const again = (await checks.listOrphanPaymentRefunds({ provider: source.provider, status: "failed", rounds: { $gt: 0 }, attempts: { $lt: maxAttempts } } as never, { order: { updated_at: "ASC" }, take: MAX_CHECKS } as never)) as unknown as Row[]
  for (const r of again) {
    const outcome = await send(checks, source, r, Number(r.amount))
    if (outcome === "refunded") await announceOrphanRefund(container, source.provider, r)
    out[outcome]++
  }
  return out
}
