import { model } from "@medusajs/framework/utils"

/**
 * One product a shopper saved to their wishlist (board #86). Saved by
 * product, not size: the size is chosen when adding to the bag.
 */
const WishlistItem = model
  .define("wishlist_item", {
    id: model.id({ prefix: "wli" }).primaryKey(),
    customer_id: model.text(),
    product_id: model.text(),
  })
  .indexes([
    { on: ["customer_id", "product_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["customer_id", "created_at"] },
  ])

export default WishlistItem
