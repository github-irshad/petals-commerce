import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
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
 *    refunds the recorded payment in full.
 * Bags still being paid for are left alone until they have been quiet for
 * `quietMinutes`, so this never races a shopper who is still checking out.
 */

export async function reconcileRazorpayCarts(container: MedusaContainer, { quietMinutes = 15, lookbackDays = 3, now = new Date() } = {}) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const payments = container.resolve(Modules.PAYMENT)
  const quietBefore = new Date(now.getTime() - quietMinutes * 60_000)
  const since = new Date(now.getTime() - lookbackDays * 86_400_000)

  const { data: sessions } = await query.graph({
    entity: "payment_session",
    fields: ["id", "payment_collection_id", "updated_at", "payment.id"],
    filters: { provider_id: RAZORPAY_PROVIDER_ID, created_at: { $gte: since }, updated_at: { $lte: quietBefore } },
    pagination: { take: 200, order: { created_at: "ASC" } },
  })
  const unpaid = (sessions as { id: string; payment_collection_id: string; payment?: { id: string } | null }[]).filter((s) => !s.payment)
  if (!unpaid.length) return { placed: 0, refunded: 0 }

  const { data: links } = await query.graph({ entity: "cart_payment_collection", fields: ["cart_id", "payment_collection_id"], filters: { payment_collection_id: unpaid.map((s) => s.payment_collection_id) } })
  const cartOf = new Map((links as { cart_id: string; payment_collection_id: string }[]).map((l) => [l.payment_collection_id, l.cart_id]))
  const cartIds = [...new Set(unpaid.map((s) => cartOf.get(s.payment_collection_id)).filter((id): id is string => !!id))]
  if (!cartIds.length) return { placed: 0, refunded: 0 }
  const [{ data: orders }, { data: carts }] = await Promise.all([
    query.graph({ entity: "order_cart", fields: ["cart_id"], filters: { cart_id: cartIds } }),
    query.graph({ entity: "cart", fields: ["id", "completed_at", "updated_at"], filters: { id: cartIds } }),
  ])
  const hasOrder = new Set((orders as { cart_id: string }[]).map((o) => o.cart_id))
  const quiet = new Set((carts as { id: string; completed_at?: unknown; updated_at: string | Date }[]).filter((c) => !c.completed_at && new Date(c.updated_at) <= quietBefore).map((c) => c.id))

  let placed = 0
  let refunded = 0
  for (const session of unpaid) {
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
      // Medusa's compensation has refunded the captured payment.
      refunded++
      logger.warn(`Cart ${cartId} was paid but the order couldn't be placed (${(e as Error).message}); payment ${payment.id} refunded.`)
    }
  }
  return { placed, refunded }
}
