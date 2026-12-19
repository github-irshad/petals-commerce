import { AbstractFulfillmentProviderService } from "@medusajs/framework/utils"
import type { CalculatedShippingOptionPrice, CalculateShippingOptionPriceDTO } from "@medusajs/framework/types"
import type { CartDeliveryQuote } from "../../lib/delivery/cart"

/**
 * "Standard delivery" (#40, ADR-006): a calculated shipping option whose
 * price is the sum of each seller package's charge (PRD §5 Delivery).
 *
 * The provider never prices from what the shopper sends. The quote is
 * worked out on the server from the cart's own items by the
 * setCalculatedShippingPricingContext hook (src/workflows/hooks/
 * delivery-pricing.ts) and handed over as `context.sbm_delivery`. With no
 * quote, or a package that can't be delivered, there is no price: Medusa
 * then refuses the option and drops it from the cart on refresh.
 *
 * Handing packages to couriers comes with Seller S3; until then
 * fulfilments are recorded like Medusa's manual provider.
 */
class SbmDeliveryProviderService extends AbstractFulfillmentProviderService {
  static identifier = "sbm-delivery"

  async getFulfillmentOptions() {
    return [{ id: "standard" }, { id: "standard-return", is_return: true }]
  }

  async validateOption() {
    return true
  }

  async validateFulfillmentData(_optionData: Record<string, unknown>, _data: Record<string, unknown>) {
    // Nothing from the shopper is kept on the shipping method.
    return {}
  }

  async canCalculate() {
    return true
  }

  async calculatePrice(
    _optionData: CalculateShippingOptionPriceDTO["optionData"],
    _data: CalculateShippingOptionPriceDTO["data"],
    context: CalculateShippingOptionPriceDTO["context"]
  ): Promise<CalculatedShippingOptionPrice> {
    const quote = (context as { sbm_delivery?: CartDeliveryQuote }).sbm_delivery
    return {
      // Undefined = no price for this cart (no address yet, or undeliverable).
      calculated_amount: (quote?.deliverable ? quote.total : undefined) as number,
      // Delivery charges include GST, like product prices.
      is_calculated_price_tax_inclusive: true,
    }
  }

  async createFulfillment() {
    return { data: {}, labels: [] }
  }

  async cancelFulfillment() {
    return {}
  }

  async createReturnFulfillment() {
    return { data: {}, labels: [] }
  }
}

export default SbmDeliveryProviderService
