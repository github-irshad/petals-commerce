import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { couponProblem } from "../lib/discounts"

/*
 * Before a shopper pays (#266), the coupons on the bag are checked again:
 * items may have been removed since the code went on. Doing it here and not
 * when the order is placed means nobody pays and is then refused. Cash on
 * delivery is checked in its own route (/store/v1/carts/:id/payment-method).
 */
export async function couponsStillFitCollection(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "cart_payment_collection", fields: ["cart_id"], filters: { payment_collection_id: req.params.id } })
  const cartId = (data[0] as { cart_id?: string } | undefined)?.cart_id
  const problem = cartId ? await couponProblem(req.scope, cartId) : null
  if (problem) return res.status(400).json({ type: "not_allowed", message: problem })
  next()
}
