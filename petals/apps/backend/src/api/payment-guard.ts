import { randomUUID } from "node:crypto"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MANUAL_PROVIDER_ID, manualPaymentsAllowed } from "../lib/payment-providers"
import { COD_PROVIDER_ID, codEligibility, isOnCod } from "../lib/cod"
import { cartDeliveryQuote } from "../lib/delivery/cart"

/*
 * No unpaid orders (#176). The India region still lists Medusa's manual
 * provider (pp_system_default), which completes an order without taking
 * money. Outside development and tests a shopper may neither start a manual
 * payment session nor complete a bag that has one.
 */
const refuse = (res: MedusaResponse) =>
  res.status(400).json({ type: "not_allowed", message: "This payment method isn't available. Please pay online." })

export function noManualPaymentSession(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const body = ((req as { validatedBody?: unknown }).validatedBody ?? req.body ?? {}) as { provider_id?: unknown }
  if (!manualPaymentsAllowed() && String(body.provider_id ?? "") === MANUAL_PROVIDER_ID) return refuse(res)
  next()
}

/*
 * Cash on delivery (#89). A COD session is made only by
 * POST /store/v1/carts/:id/payment-method, after the bag passed the COD
 * rules and its delivery was re-priced with the fee; Medusa's own route may
 * not make one. While a bag is on COD it can't start an online payment
 * either (that would charge the COD fee online): switch to online first.
 */
export async function codSessionsOnlyThroughCheckout(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const body = ((req as { validatedBody?: unknown }).validatedBody ?? req.body ?? {}) as { provider_id?: unknown }
  if (String(body.provider_id ?? "") === COD_PROVIDER_ID) {
    return res.status(400).json({ type: "not_allowed", message: "Choose cash on delivery on the payment step." })
  }
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({ entity: "cart_payment_collection", fields: ["cart_id"], filters: { payment_collection_id: req.params.id } })
  const cartId = (links[0] as { cart_id?: string } | undefined)?.cart_id
  if (cartId) {
    const { data } = await query.graph({ entity: "cart", fields: ["id", "metadata"], filters: { id: cartId } })
    if (isOnCod((data[0] as { metadata?: Record<string, unknown> | null } | undefined)?.metadata)) {
      return res.status(400).json({ type: "not_allowed", message: "Your bag is set to cash on delivery. Choose online payment first." })
    }
    // Vacation may have started since delivery was chosen (#116): stop before any money moves. COD re-checks the quote itself.
    const quote = await cartDeliveryQuote(req.scope, cartId)
    if (!quote.deliverable && quote.reason === "seller_away") {
      return res.status(400).json({ type: "not_allowed", message: "A seller in your bag isn't taking orders right now. Remove their items to pay for the rest." })
    }
  }
  next()
}

/**
 * Holds the shopper's COD lock from the check below until the order is
 * placed, so two bags sent together can't both pass the open-order limit
 * (#270). Each request has its own lock, so the same bag sent again can't free
 * it early; once that bag is placed, sending it again returns its order. If the
 * shopper's connection drops, the order may still be on its way, so the lock
 * then runs out by itself.
 */
async function oneCodCheckoutAtATime(req: MedusaRequest, res: MedusaResponse, customerId: string) {
  const locking = req.scope.resolve(Modules.LOCKING)
  const key = `cod-checkout:${customerId}`
  const ownerId = randomUUID()
  try {
    await locking.acquire(key, { ownerId, expire: 60 })
  } catch {
    return false
  }
  res.once("finish", () => void locking.release(key, { ownerId }).catch(() => undefined))
  return true
}

/** Placing a COD order re-checks the rules and that delivery was priced with the fee; a bag on COD can't be paid any other way. */
export async function codCompletionRules(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: ["id", "customer_id", "metadata", "completed_at", "shipping_methods.amount", "payment_collection.payment_sessions.provider_id"],
    filters: { id: req.params.id },
  })
  const cart = data[0] as
    | { customer_id?: string | null; metadata?: Record<string, unknown> | null; completed_at?: unknown; shipping_methods?: ({ amount?: unknown } | null)[]; payment_collection?: { payment_sessions?: ({ provider_id?: string } | null)[] } | null }
    | undefined
  // A completed bag returns its order (Medusa); nothing to check.
  if (!cart || cart.completed_at) return next()
  const cod = (cart.payment_collection?.payment_sessions ?? []).some((s) => s?.provider_id === COD_PROVIDER_ID)
  const onCod = isOnCod(cart.metadata)
  if (!cod && !onCod) return next()
  if (!cod || !onCod) return res.status(400).json({ type: "not_allowed", message: "Please choose how to pay again." })
  if (cart.customer_id && !(await oneCodCheckoutAtATime(req, res, cart.customer_id))) {
    return res.status(409).json({ type: "conflict", message: "Another cash on delivery order of yours is being placed. Please try again in a minute." })
  }
  const quote = await cartDeliveryQuote(req.scope, req.params.id)
  const eligibility = await codEligibility(req.scope, req.params.id, quote.deliverable)
  if (!eligibility.available) {
    return res.status(400).json({ type: "not_allowed", message: eligibility.reasons[0]?.message ?? "Cash on delivery isn't available for this order.", cod: eligibility })
  }
  // Delivery on the bag must be today's price including the fee (it changes with the bag; the payment step sets it again).
  const charged = (cart.shipping_methods ?? []).reduce((a, m) => a + Number(m?.amount ?? 0), 0)
  if (!quote.deliverable || Math.round(charged * 100) !== Math.round(quote.total * 100) || quote.cod_fee !== eligibility.fee) {
    return res.status(400).json({ type: "not_allowed", message: "Please choose how to pay again." })
  }
  next()
}

/** Customer metadata holds admin-only flags (cod_blocked, #89): shoppers can't send any. */
export function noShopperCustomerMetadata(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const body = (req.body ?? {}) as { metadata?: unknown }
  if (body.metadata !== undefined) return res.status(400).json({ type: "invalid_data", message: "That information can't be saved on an account." })
  next()
}

export async function noManualPaymentCompletion(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if (manualPaymentsAllowed()) return next()
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["payment_collection.payment_sessions.provider_id", "payment_collection.payment_sessions.status"],
    filters: { id: req.params.id },
  })
  const sessions = ((data[0] as { payment_collection?: { payment_sessions?: ({ provider_id?: string } | null)[] } | null } | undefined)?.payment_collection?.payment_sessions ?? []).filter(Boolean)
  if (sessions.some((s) => s!.provider_id === MANUAL_PROVIDER_ID)) return refuse(res)
  next()
}
