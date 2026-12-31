import { model } from "@medusajs/framework/utils"

/**
 * One stretch of time in which a variant was on the shop at one price (#280),
 * sale prices included. The open row (no `to_at`) is today's price. A new row
 * starts when the price changes or a sale starts or ends; none is open while
 * the product is off the shop.
 */
const PricePeriod = model
  .define("price_period", {
    id: model.id({ prefix: "pper" }).primaryKey(),
    variant_id: model.text(),
    // ₹, what the shopper paid
    amount: model.bigNumber(),
    on_sale: model.boolean().default(false),
    // On sale only: the lowest price in the 30 days before the sale began, when it is higher than `amount`. The only old price the shop may show.
    prior_amount: model.bigNumber().nullable(),
    from_at: model.dateTime(),
    to_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["variant_id"], unique: true, where: "to_at IS NULL AND deleted_at IS NULL" },
    { on: ["variant_id", "from_at"] },
  ])

export default PricePeriod
