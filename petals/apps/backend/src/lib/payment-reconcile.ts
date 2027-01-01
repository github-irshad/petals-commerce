import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { razorpayPaymentSource } from "../modules/payment-razorpay/orphans"
import { RAZORPAY_PROVIDER_ID } from "./payment-providers"

/*
 * Paid but no order (#42, lifecycles §5). Razorpay captures the money the
 * moment the shopper pays. Normally the shopper's browser or Razorpay's
 * webhook then places the order. If neither did (the shopper closed the
 * window and the webhook was lost), or placing it failed (an item sold out
 * meanwhile), the money would sit with us and no order would exist.
 *
 * This finds open bags with a Razorpay session that nobody has touched for
 * a while and settles them the way checkout would:
 * 1. record the payment through the payment module; our provider asks
 *    Razorpay, so this happens only if Razorpay says it was paid in full;
 * 2. place the order (idempotent, under Medusa's lock on the cart);
 * 3. if the order can't be placed, Medusa's cart-completion compensation
 *    refunds the recorded payment in full. If that refund fails, the bag
 *    keeps its recorded payment and the next runs try again.
 * Bags still being paid for are left alone until they have been quiet for
 * `quietMinutes`, so this never races a shopper who is still checking out.
 */

type Session = { id: string; payment_collection_id: string; created_at: string | Date; data?: Record<string, unknown> | null; payment?: { id: string } | null }
const PAGE = 500

/**
 * Which bags were paid comes from one list of the provider's recent payments,
 * so an abandoned bag costs no request however many there are (EC-298).
 * `paymentHours` is how far back that list goes: the job reads the last 2
 * hours each time and the whole look-back once an hour.
 */
export async function reconcileRazorpayCarts(container: MedusaContainer, { quietMinutes = 15, lookbackDays = 3, paymentHours = lookbackDays * 24, now = new Date() } = {}) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const payments = container.resolve(Modules.PAYMENT)
  const source = razorpayPaymentSource()
  if (!source) return { placed: 0, refunded: 0 }
  const quietBefore = new Date(now.getTime() - quietMinutes * 60_000)
  const since = new Date(now.getTime() - lookbackDays * 86_400_000)

  const open: Session[] = []
  for (let skip = 0; ; skip += PAGE) {
    const { data } = await query.graph({
      entity: "payment_session",
      fields: ["id", "payment_collection_id", "created_at", "data", "payment.id"],
      filters: { provider_id: RAZORPAY_PROVIDER_ID, created_at: { $gte: since }, updated_at: { $lte: quietBefore } },
      pagination: { take: PAGE, skip, order: { created_at: "ASC", id: "ASC" } },
    })
    open.push(...(data as unknown as Session[]))
    if (data.length < PAGE) break
  }
  if (!open.length) return { placed: 0, refunded: 0 }

  // No payment is older than the oldest open session it could be for.
  const from = new Date(Math.max(new Date(open[0].created_at).getTime() - 60_000, now.getTime() - paymentHours * 3_600_000))
  const { orderIds, complete } = await source.listPaidOrders(from, now)
  if (!complete) logger.error("Payment check: more recent payments than one run reads; the oldest wait for the check of payments without an order.")
  const paid = open.filter((s) => orderIds.has(source.orderIdOf(s.data) ?? ""))
  if (!paid.length) return { placed: 0, refunded: 0 }

  const { data: links } = await query.graph({ entity: "cart_payment_collection", fields: ["cart_id", "payment_collection_id"], filters: { payment_collection_id: paid.map((s) => s.payment_collection_id) } })
  const cartOf = new Map((links as { cart_id: string; payment_collection_id: string }[]).map((l) => [l.payment_collection_id, l.cart_id]))
  const cartIds = [...new Set(paid.map((s) => cartOf.get(s.payment_collection_id)).filter((id): id is string => !!id))]
  if (!cartIds.length) return { placed: 0, refunded: 0 }
  const [{ data: orders }, { data: carts }] = await Promise.all([
    query.graph({ entity: "order_cart", fields: ["cart_id"], filters: { cart_id: cartIds } }),
    query.graph({ entity: "cart", fields: ["id", "completed_at", "updated_at"], filters: { id: cartIds } }),
  ])
  const hasOrder = new Set((orders as { cart_id: string }[]).map((o) => o.cart_id))
  const quiet = new Set((carts as { id: string; completed_at?: unknown; updated_at: string | Date }[]).filter((c) => !c.completed_at && new Date(c.updated_at) <= quietBefore).map((c) => c.id))

  let placed = 0
  let refunded = 0
  for (const session of paid) {
    const cartId = cartOf.get(session.payment_collection_id)
    if (!cartId || hasOrder.has(cartId) || !quiet.has(cartId)) continue
    let payment: Awaited<ReturnType<typeof payments.authorizePaymentSession>> = null
    try {
      payment = await payments.authorizePaymentSession(session.id, {})
    } catch {
      continue // Razorpay has no full payment for it: nothing to settle.
    }
    if (!payment) continue
    try {
      await completeCartWorkflow(container).run({ input: { id: cartId } })
      placed++
      logger.warn(`Cart ${cartId} was paid but had no order; order placed by the payment check.`)
    } catch (e) {
      // Medusa's compensation refunds the captured payment, and only logs it when that fails.
      const { data } = await query.graph({ entity: "refund", fields: ["id"], filters: { payment_id: payment.id } })
      if (!data.length) {
        logger.error(`Cart ${cartId} was paid but the order couldn't be placed (${(e as Error).message}), and refunding payment ${payment.id} failed; the next run tries again.`)
        continue
      }
      refunded++
      logger.warn(`Cart ${cartId} was paid but the order couldn't be placed (${(e as Error).message}); payment ${payment.id} refunded.`)
    }
  }
  return { placed, refunded }
}

/**
 * True when the bag has a payment recorded earlier, no order, and the
 * provider says that money is no longer with us. When the provider can't be
 * asked, the record stands: stopping here would refund a good payment.
 */
export async function paymentGone(container: MedusaContainer, cartId: string): Promise<boolean> {
  const source = razorpayPaymentSource()
  if (!source) return false
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({ entity: "cart_payment_collection", fields: ["payment_collection_id"], filters: { cart_id: cartId } })
  const collectionId = (links[0] as { payment_collection_id?: string } | undefined)?.payment_collection_id
  if (!collectionId) return false
  const [{ data: sessions }, { data: orders }] = await Promise.all([
    query.graph({ entity: "payment_session", fields: ["data", "payment.id"], filters: { payment_collection_id: collectionId, provider_id: RAZORPAY_PROVIDER_ID } }),
    query.graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } }),
  ])
  const recorded = (sessions as unknown as Session[]).find((s) => s.payment)
  const paymentId = source.paymentIdOf(recorded?.data)
  if (!paymentId || orders.length) return false
  try {
    return !(await source.isHeld(paymentId))
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Couldn't ask about payment ${paymentId} of cart ${cartId}: ${(e as Error).message}`)
    return false
  }
}
