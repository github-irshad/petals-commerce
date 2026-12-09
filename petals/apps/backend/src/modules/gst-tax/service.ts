import type { ITaxProvider, TaxTypes } from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"
import { normaliseState, resolveRate, splitGst } from "./gst"

type Options = {
  /** The supplier's state code (ISO 3166-2 without "IN-"), e.g. "KL". */
  origin_state?: string
  /** True when catalogue prices already include GST (MRP style). */
  prices_include_tax?: boolean
}

/**
 * GST tax provider for India.
 * - Picks the rate Medusa matched for the item (default or product-type rate).
 * - Applies the price slab stored in that rate's metadata.
 * - Returns CGST + SGST or IGST lines depending on the delivery state.
 *
 * Until each seller has its own state (seller model, board #96), the supplier
 * state comes from the provider options.
 */
export default class GstTaxProvider implements ITaxProvider {
  static identifier = "gst"

  protected readonly originState_: string | null
  protected readonly pricesIncludeTax_: boolean

  constructor(_container: Record<string, unknown>, options: Options = {}) {
    this.originState_ = normaliseState(options.origin_state)
    this.pricesIncludeTax_ = options.prices_include_tax ?? true
  }

  getIdentifier(): string {
    return GstTaxProvider.identifier
  }

  async getTaxLines(
    itemLines: TaxTypes.ItemTaxCalculationLine[],
    shippingLines: TaxTypes.ShippingTaxCalculationLine[],
    context: TaxTypes.TaxCalculationContext
  ): Promise<(TaxTypes.ItemTaxLineDTO | TaxTypes.ShippingTaxLineDTO)[]> {
    const destination = normaliseState(context.address?.province_code)
    const providerId = this.getIdentifier()

    const items = itemLines.flatMap(({ line_item, rates }) => {
      const unitPrice = MathBN.convert(line_item.unit_price ?? 0).toNumber()
      return rates.flatMap((rate) =>
        splitGst(
          resolveRate(rate, unitPrice, this.pricesIncludeTax_),
          this.originState_,
          destination,
          rate.id
        ).map((line) => ({
          ...line,
          line_item_id: line_item.id,
          provider_id: providerId,
        }))
      )
    })

    const shipping = shippingLines.flatMap(({ shipping_line, rates }) =>
      rates.flatMap((rate) =>
        splitGst(rate.rate ?? 0, this.originState_, destination, rate.id).map(
          (line) => ({
            ...line,
            shipping_line_id: shipping_line.id,
            provider_id: providerId,
          })
        )
      )
    )

    return [...items, ...shipping]
  }
}
