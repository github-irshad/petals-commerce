import type { HttpTypes } from "@medusajs/types"
import type { BagDelivery } from "@lib/data/delivery"

/*
 * Checkout steps (#173–#176, design canvas "Checkout"): Contact → Delivery
 * address → Delivery → Payment. The current step comes from the bag on the
 * server, never from the URL alone; `?step=` can only go back to a step
 * that is already done ("Change").
 */
export const STEPS = ["contact", "address", "delivery", "payment"] as const
export type Step = (typeof STEPS)[number]

export const STEP_TITLES: Record<Step, string> = {
  contact: "Contact",
  address: "Delivery address",
  delivery: "Delivery",
  payment: "Payment",
}

/** The furthest step the shopper can be on. */
export function currentStep(cart: HttpTypes.StoreCart, signedIn: boolean, delivery: BagDelivery | null): Step {
  if (!signedIn) return "contact"
  const a = cart.shipping_address
  if (!a?.address_1 || !a.postal_code || !delivery?.deliverable) return "address"
  if (!cart.shipping_methods?.length) return "delivery"
  return "payment"
}

/** The step to show: the requested one if it is already reachable, else the current one. */
export function shownStep(current: Step, requested?: string | null): Step {
  // The starter payment and review steps still use ?step=review (until #176).
  const want = requested === "review" ? "payment" : requested
  const i = STEPS.indexOf(want as Step)
  return i >= 0 && i <= STEPS.indexOf(current) ? (want as Step) : current
}
