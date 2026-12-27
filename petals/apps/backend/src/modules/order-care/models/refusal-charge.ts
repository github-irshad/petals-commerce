import { model } from "@medusajs/framework/utils"

/**
 * What a cash on delivery package cost us and the seller in couriers because
 * the shopper refused it at the door (#271). One row per package, written once
 * whatever the setting is, so our team always sees the loss.
 *
 * `not_charged`: the shopper hadn't been told when they ordered, so it is only
 * a record. `owed`: added to their next order. `paid` and `waived` are final.
 */
const RefusalCharge = model
  .define("refusal_charge", {
    id: model.id({ prefix: "rfch" }).primaryKey(),
    // The package's order, and the checkout number the shopper knows (SBM-1001).
    order_id: model.text(),
    order_number: model.text(),
    seller_id: model.text(),
    // Null once the account is erased.
    customer_id: model.text().nullable(),
    // Rupees: the courier out (without the cash on delivery fee) and back.
    amount: model.bigNumber(),
    // The part the seller bears until it is paid.
    seller_share: model.bigNumber(),
    status: model.enum(["not_charged", "owed", "paid", "waived"]),
    // The checkout that paid it.
    paid_order_group_id: model.text().nullable(),
    paid_at: model.dateTime().nullable(),
    // The seller's share is back on their ledger.
    seller_credited: model.boolean().default(false),
    // Waived: by which admin, and why.
    waived_by: model.text().nullable(),
    note: model.text().nullable(),
  })
  .indexes([
    { on: ["order_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["customer_id", "status"] },
    { on: ["status", "created_at"] },
    { on: ["paid_order_group_id"] },
  ])

export default RefusalCharge
