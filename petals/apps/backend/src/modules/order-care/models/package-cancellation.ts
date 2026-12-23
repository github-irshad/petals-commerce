import { model } from "@medusajs/framework/utils"

/**
 * A shopper's or the team's cancellation of one package (seller order), #44,
 * lifecycles §4. `requested` waits for the team (package already packed);
 * `cancelled` is done (Medusa order cancelled, stock released, refund
 * recorded); `rejected` was refused with a note. At most one open or done
 * cancellation per package (partial unique index), so a double tap or two
 * tabs can't cancel twice.
 */
const PackageCancellation = model
  .define("package_cancellation", {
    id: model.id({ prefix: "pcan" }).primaryKey(),
    order_id: model.text(),
    order_group_id: model.text(),
    customer_id: model.text().nullable(),
    seller_id: model.text().nullable(),
    status: model.enum(["requested", "cancelled", "rejected"]),
    // What the package was when asked: placed (instant) or packed (request only).
    stage: model.enum(["placed", "packed"]),
    reason: model.text(),
    note: model.text().nullable(),
    requested_by: model.enum(["shopper", "admin"]),
    actor_id: model.text().nullable(),
    decided_by: model.text().nullable(),
    decided_at: model.dateTime().nullable(),
    decision_note: model.text().nullable(),
  })
  .indexes([
    { on: ["order_id"], unique: true, where: "status != 'rejected' AND deleted_at IS NULL" },
    { on: ["order_group_id"] },
    { on: ["customer_id"] },
    { on: ["status", "created_at"] },
  ])

export default PackageCancellation
