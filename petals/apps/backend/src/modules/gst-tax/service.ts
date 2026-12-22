import type { ITaxProvider, TaxTypes } from "@medusajs/framework/types"
import { MathBN } from "@medusajs/framework/utils"
import { normaliseState, resolveRate, splitGst, splitGstByShares, type GstOrigins } from "./gst"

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
 * The supplier is the seller (#196): each item is taxed from its seller's
 * state, and the delivery charge from each package's seller, weighted by that
 * package's charge. The origins come from our setTaxLineContext hooks
 * (additional_context.sbm_gst, built on the server, never from the shopper).
 * The provider option origin_state is only the fallback for a seller with no
 * state yet.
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
    const origins = (context.additional_context?.sbm_gst ?? null) as GstOrigins | null
    const itemOrigin = (id: string) => normaliseState(origins?.items?.[id]) ?? this.originState_

    const items = itemLines.flatMap(({ line_item, rates }) => {
      const unitPrice = MathBN.convert(line_item.unit_price ?? 0).toNumber()
      return rates.flatMap((rate) =>
        splitGst(
          resolveRate(rate, unitPrice, this.pricesIncludeTax_),
          itemOrigin(line_item.id),
          destination,
          rate.id
        ).map((line) => ({
          ...line,
          line_item_id: line_item.id,
          provider_id: providerId,
        }))
      )
    })

    const shipping = shippingLines.flatMap(({ shipping_line, rates }) => {
      const shares = (origins?.shipping?.[shipping_line.id] ?? []).map((s) => ({
        origin: normaliseState(s.origin) ?? this.originState_,
        weight: Number(s.weight) || 0,
      }))
      return rates.flatMap((rate) =>
        (shares.length
          ? splitGstByShares(rate.rate ?? 0, shares, destination, rate.id)
          : splitGst(rate.rate ?? 0, this.originState_, destination, rate.id)
        ).map(
          (line) => ({
            ...line,
            shipping_line_id: shipping_line.id,
            provider_id: providerId,
          })
        )
      )
    })

    return [...items, ...shipping]
  }
}
