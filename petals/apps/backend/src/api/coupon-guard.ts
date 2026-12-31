import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { couponProblem } from "../lib/discounts"
import { syncRefusalCharges } from "../lib/order-care/refusals"

const cartOfCollection = async (req: MedusaRequest) => {
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart_payment_collection", fields: ["cart_id"], filters: { payment_collection_id: req.params.id } })
  return (data[0] as { cart_id?: string } | undefined)?.cart_id
}

/** A bag whose order is already placed never starts another payment: Razorpay's webhook may have placed it while a checkout page was still open. */
export async function bagStillOpen(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const cartId = await cartOfCollection(req)
  if (cartId) {
    const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart", fields: ["completed_at"], filters: { id: cartId } })
    if ((data[0] as { completed_at?: unknown } | undefined)?.completed_at) return res.status(400).json({ type: "not_allowed", message: "Your order has already been placed." })
  }
  next()
}

/*
 * Before a shopper pays (#266), the coupons on the bag are checked again:
 * items may have been removed since the code went on. Doing it here and not
 * when the order is placed means nobody pays and is then refused. Cash on
 * delivery is checked in its own route (/store/v1/carts/:id/payment-method).
 */
export async function couponsStillFitCollection(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const cartId = await cartOfCollection(req)
  const problem = cartId ? await couponProblem(req.scope, cartId) : null
  if (problem) return res.status(400).json({ type: "not_allowed", message: problem })
  next()
}

/*
 * The courier cost of an order the shopper refused (#271) goes on the bag when
 * delivery is chosen, so they see it on the payment step. A failure here never
 * blocks delivery: the check below comes before any payment.
 */
export async function refusalChargesOnBag(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  try {
    await syncRefusalCharges(req.scope, req.params.id)
  } catch (e) {
    req.scope.resolve(ContainerRegistrationKeys.LOGGER).warn(`Refusal charges on bag ${req.params.id}: ${(e as Error).message}`)
  }
  next()
}

/** A payment never starts for a total the shopper hasn't seen: when the charge changed the bag, they look and press Pay again. */
export async function refusalChargesSeen(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  try {
    const cartId = await cartOfCollection(req)
    if (cartId && (await syncRefusalCharges(req.scope, cartId))) {
      return res.status(400).json({ type: "not_allowed", message: "Your total has changed because of an earlier order you refused. Please check the new total, then pay." })
    }
    next()
  } catch (e) {
    next(e)
  }
}
