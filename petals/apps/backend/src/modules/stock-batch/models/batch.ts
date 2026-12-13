import { model } from "@medusajs/framework/utils"

/**
 * A batch of a skin or hair care variant (board #110, backend-schema §4.3):
 * stock is counted batch by batch, orders take the batch that expires first,
 * and a batch with less than the category's minimum shelf life left comes
 * off sale. `variant_id`, `product_id` and `seller_id` refer to records in
 * other modules (read-only link to the variant); they are set once.
 */
const Batch = model
  .define("batch", {
    id: model.id({ prefix: "bat" }).primaryKey(),
    variant_id: model.text(),
    product_id: model.text(),
    seller_id: model.text(),
    batch_number: model.text(),
    // "YYYY-MM", as printed on the pack
    made_on: model.text(),
    best_before: model.text(),
    // Last moment of the best-before month; what expiry checks use
    expires_at: model.dateTime(),
    quantity: model.number(),
    status: model.enum(["live", "off_sale", "expired", "recalled"]).default("live"),
  })
  .indexes([
    { on: ["variant_id", "batch_number"], unique: true, where: "deleted_at IS NULL" },
    { on: ["expires_at", "status"] },
    { on: ["seller_id"] },
  ])

export default Batch
