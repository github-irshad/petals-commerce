import { transferCartCustomerWorkflow } from "@medusajs/medusa/core-flows"
import { stopPaymentIfOwed } from "../../lib/order-care/refusals"

/** A bag filled while signed out joins an account at sign-in: a payment started before that doesn't include what the account owes (#271). */
transferCartCustomerWorkflow.hooks.validate(async ({ input, cart }, { container }) => {
  if (cart.customer_id !== input.customer_id) await stopPaymentIfOwed(container, input.id, input.customer_id)
})
