import { model } from "@medusajs/framework/utils"

/**
 * A shopper's "request a product" (board #95), sent from the search page
 * when nothing matched. Listed in admin so Mike can look for it. The
 * email is optional and only kept if the shopper gives it.
 */
const ProductRequest = model
  .define("product_request", {
    id: model.id({ prefix: "preq" }).primaryKey(),
    sales_channel_id: model.text(),
    // What they searched for or are looking for
    query: model.text(),
    details: model.text().nullable(),
    email: model.text().nullable(),
    status: model.enum(["new", "reviewed", "added", "declined"]).default("new"),
    admin_note: model.text().nullable(),
  })
  .indexes([{ on: ["status", "created_at"] }, { on: ["sales_channel_id"] }])

export default ProductRequest
