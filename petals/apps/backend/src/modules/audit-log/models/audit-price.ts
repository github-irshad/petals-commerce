import { model } from "@medusajs/framework/utils"

/**
 * The price we last saw (#49), one row per price. Medusa deletes the old
 * price before anyone hears about the change, so the "before" of a price
 * change comes from here.
 */
const AuditPrice = model
  .define("audit_price", {
    id: model.id({ prefix: "audp" }).primaryKey(),
    price_set_id: model.text(),
    price_id: model.text(),
    // What the price is for: currency, price list, quantities and rules.
    slot: model.text(),
    value: model.json(),
    seen_at: model.dateTime(),
  })
  .indexes([{ on: ["price_set_id"] }, { on: ["price_id"] }])

export default AuditPrice
