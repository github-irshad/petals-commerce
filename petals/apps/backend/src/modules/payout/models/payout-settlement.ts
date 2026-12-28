import { model } from "@medusajs/framework/utils"

/**
 * An order whose outcome is final and whose amounts are on the ledger (#121).
 * One per seller order. If a return is decided differently later (an appeal),
 * the order is worked out again and only the difference is added.
 */
const PayoutSettlement = model
  .define("payout_settlement", {
    id: model.id({ prefix: "pset" }).primaryKey(),
    order_id: model.text(),
    seller_id: model.text(),
    outcome: model.enum(["delivered", "undelivered", "cancelled"]),
    // What the seller gets for it, ₹; may be negative.
    net: model.bigNumber(),
    settled_at: model.dateTime(),
    // Returns changed after this are looked at again.
    checked_at: model.dateTime(),
  })
  .indexes([
    { on: ["order_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["seller_id"] },
  ])

export default PayoutSettlement
