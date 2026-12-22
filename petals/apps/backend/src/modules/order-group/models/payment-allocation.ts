import { model } from "@medusajs/framework/utils"
import OrderGroup from "./order-group"

/**
 * How the checkout's one payment is shared out (ADR-004): one row per seller
 * order. Refunds and payouts for a seller order are capped by its amount.
 */
const PaymentAllocation = model
  .define("payment_allocation", {
    id: model.id({ prefix: "palloc" }).primaryKey(),
    order_id: model.text(),
    seller_id: model.text().nullable(),
    amount: model.bigNumber(),
    order_group: model.belongsTo(() => OrderGroup, { mappedBy: "allocations" }),
  })
  .indexes([
    { on: ["order_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["seller_id"] },
  ])

export default PaymentAllocation
