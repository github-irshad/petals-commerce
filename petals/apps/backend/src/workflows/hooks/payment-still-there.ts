import { MedusaError } from "@medusajs/framework/utils"
import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { paymentGone } from "../../lib/payment-reconcile"

/**
 * Medusa asks the provider about a payment once and then trusts its own
 * record. If placing the order failed and the refund went through but its
 * answer was lost, that record still says paid: the order would go out
 * without money.
 */
completeCartWorkflow.hooks.validate(async ({ input }, { container }) => {
  if (await paymentGone(container, input.id)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Your earlier payment was refunded. Please pay again to place the order.")
  }
})
