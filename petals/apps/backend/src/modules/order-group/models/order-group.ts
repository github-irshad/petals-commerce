import { model } from "@medusajs/framework/utils"
import PaymentAllocation from "./payment-allocation"

/**
 * One checkout (ADR-004, ADR-007): what the shopper sees as their order
 * (SBM-1001), grouping one Medusa order per seller. `checkout_order_id` is
 * the order Medusa completed from the bag; it keeps the payment. With one
 * seller it is also the seller order; with several it is an archived
 * checkout record and each seller has its own order.
 */
const OrderGroup = model
  .define("order_group", {
    id: model.id({ prefix: "ogrp" }).primaryKey(),
    display_id: model.autoincrement(),
    customer_id: model.text().nullable(),
    cart_id: model.text(),
    checkout_order_id: model.text(),
    currency_code: model.text(),
    total: model.bigNumber(),
    allocations: model.hasMany(() => PaymentAllocation, { mappedBy: "order_group" }),
  })
  .cascades({ delete: ["allocations"] })
  .indexes([
    { on: ["cart_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["checkout_order_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["customer_id"] },
  ])

export default OrderGroup
