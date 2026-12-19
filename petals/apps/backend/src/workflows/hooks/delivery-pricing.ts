import { calculateShippingOptionsPricesWorkflow, listShippingOptionsForCartWithPricingWorkflow } from "@medusajs/medusa/core-flows"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { cartDeliveryQuote } from "../../lib/delivery/cart"

/**
 * Prices "Standard delivery" (#40, ADR-006). Medusa runs these hooks on the
 * server before it asks the fulfillment provider for a calculated price:
 * listing options, adding the method to the cart and every cart refresh go
 * through listShippingOptionsForCartWithPricingWorkflow;
 * POST /store/shipping-options/:id/calculate goes through
 * calculateShippingOptionsPricesWorkflow. The quote is built from the cart's
 * own lines, so a shopper can't change what they are charged.
 */
listShippingOptionsForCartWithPricingWorkflow.hooks.setCalculatedShippingPricingContext(async ({ input }, { container }) => {
  return new StepResponse({ sbm_delivery: await cartDeliveryQuote(container, input.cart_id) })
})

calculateShippingOptionsPricesWorkflow.hooks.setCalculatedShippingPricingContext(async ({ input }, { container }) => {
  return new StepResponse({ sbm_delivery: await cartDeliveryQuote(container, input.cart_id) })
})
