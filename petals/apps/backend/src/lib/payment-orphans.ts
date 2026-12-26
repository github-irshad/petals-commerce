import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { announceRefund } from "./audit/context"
import { PAYMENT_CHECK_MODULE } from "../modules/payment-check"
import type PaymentCheckModuleService from "../modules/payment-check/service"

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
 * that row's id as its receipt, and only what is still unrefunded is sent.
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
  /** Our payment session the provider order was made for, or null if it isn't one of ours. */
  sessionOf(providerOrderId: string): Promise<string | null>
  /** The provider payment id kept on a Medusa payment's data. */
  paymentIdOf(data: Record<string, unknown> | null | undefined): string | undefined
  /** The provider order id kept on a payment session's data. */
  orderIdOf(data: Record<string, unknown> | null | undefined): string | undefined
  refund(paymentId: string, amount: number, notes: Record<string, string>, receipt: string): Promise<{ id: string }>
}

type Options = { quietMinutes?: number; lookbackDays?: number; now?: Date; maxAttempts?: number; maxRefundsPerRun?: number }
export type OrphanResult = { refunded: number; failed: number; deferred: number }

const PAGE = 500
/** A "pending" row younger than this belongs to a run that may still be going. */
const IN_FLIGHT_MS = 15 * 60_000

type Row = { id: string; status: "pending" | "refunded" | "failed"; attempts: number; updated_at: string | Date }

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
    if (result.refunded + result.failed >= maxRefundsPerRun) {
      logger.error(`Payment check (${source.provider}): more than ${maxRefundsPerRun} payments to refund in one run; stopped. Check the Payment refunds page.`)
      break
    }

    // Which bag the session belonged to, if Medusa still has it (replaced sessions are hard-deleted).
    const sid = sessionId
    const first = await sessionRow(query, sid)
    const cartId = first ? (((await query.graph({ entity: "cart_payment_collection", fields: ["cart_id"], filters: { payment_collection_id: first.payment_collection_id } })).data[0] as { cart_id?: string } | undefined)?.cart_id ?? null) : null

    // Decide and refund under the bag's lock (the one Medusa's cart completion takes), from a fresh read.
    const decideAndRefund = async (): Promise<{ outcome: "refunded" | "failed" | "skipped" | "deferred"; reason?: string }> => {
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
      const currency = String(p.currency ?? "inr").toLowerCase()
      await announceRefund(container, { key: `${source.provider}:${p.id}`, entity_type: "provider_payment", entity_id: p.id, after: { amount: (p.amount - p.refunded) / 100, currency_code: currency, provider: source.provider, for: "payment without an order" } })
    }
    if (outcome === "failed") {
      result.failed++
    }
    if (outcome !== "skipped") {
      const msg = `Payment check (${source.provider}): payment ${p.id} (₹${((p.amount - p.refunded) / 100).toFixed(2)}) had no order. ${reason} Refund ${outcome}.`
      if (outcome === "refunded") logger.warn(msg)
      else logger.error(msg)
    }
  }
  return result
}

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
): Promise<"refunded" | "failed" | "skipped"> {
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
    if (existing.status === "pending" && ctx.now.getTime() - new Date(existing.updated_at).getTime() < IN_FLIGHT_MS) return "skipped"
    row = existing
  }
  const attempts = row.attempts + 1
  await checks.updateOrphanPaymentRefunds({ id: row.id, status: "pending", attempts, amount })
  try {
    const refund = await source.refund(p.id, amount, { reason: "payment_without_order", check_id: row.id }, row.id)
    await checks.updateOrphanPaymentRefunds({ id: row.id, status: "refunded", provider_refund_id: refund.id, error: null })
    return "refunded"
  } catch (e) {
    await checks.updateOrphanPaymentRefunds({ id: row.id, status: "failed", error: String((e as Error).message ?? e).slice(0, 500) })
    return "failed"
  }
}
