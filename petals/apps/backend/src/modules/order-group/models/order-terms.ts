import { model } from "@medusajs/framework/utils"

/**
 * The rules a seller order was sold under (#202, PRD §5 "Rules in force at
 * order time"): fees, delivery, return window, COD and the policy and
 * agreement versions in force when it was placed. Written once, never
 * updated; payouts, refunds, returns and claims read this, not today's
 * settings. Tax follows the law at invoice date, so it isn't here.
 */
const OrderTerms = model
  .define("order_terms", {
    id: model.id({ prefix: "oterm" }).primaryKey(),
    order_id: model.text(),
    order_group_id: model.text(),
    seller_id: model.text().nullable(),
    fee_rule: model.text(),
    // Whole percent, for reading at a glance; the exact rate of each item is in fee_lines (#119).
    commission_percent: model.number(),
    fixed_fee: model.bigNumber(),
    // The commission rate each item was sold at (FeeLine[] in src/lib/fees.ts); null on orders placed before #119.
    fee_lines: model.json().nullable(),
    fee_gst_percent: model.number(),
    // The money rules it was sold under (#266): their version and a full copy (MoneyRules in src/lib/money-rules.ts); null on older orders.
    money_rule: model.text().nullable(),
    money_rules: model.json().nullable(),
    // Who paid for each item's coupon discount (DiscountLine[] in src/lib/discounts.ts), and the totals.
    discount_lines: model.json().nullable(),
    platform_discount: model.bigNumber().nullable(),
    seller_discount: model.bigNumber().nullable(),
    // Our part of a coupon on the delivery charge.
    platform_delivery_discount: model.bigNumber().nullable(),
    delivery_zone: model.text().nullable(),
    weight_slab_g: model.number().nullable(),
    delivery_charge: model.bigNumber(),
    // The delivery promise shown at checkout (#177), as IST calendar dates.
    arrives_from: model.text().nullable(),
    arrives_to: model.text().nullable(),
    // When the seller must have dispatched it (#116); null for orders placed before deadlines existed.
    dispatch_by: model.dateTime().nullable(),
    // When the seller must have accepted it (#113), else it is cancelled; null (older orders) never cancels.
    accept_by: model.dateTime().nullable(),
    return_window_days: model.number(),
    cod: model.boolean().default(false),
    // This seller order's share of the cash on delivery fee (#89), inside its delivery charge on the order.
    cod_fee: model.bigNumber().default(0),
    shopper_terms_version: model.text().nullable(),
    returns_policy_version: model.text().nullable(),
    privacy_version: model.text().nullable(),
    seller_agreement_version: model.text().nullable(),
    placed_at: model.dateTime(),
  })
  .indexes([
    { on: ["order_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["order_group_id"] },
    { on: ["seller_id"] },
    { on: ["accept_by"] },
  ])

export default OrderTerms
