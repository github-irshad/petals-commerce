import { model } from "@medusajs/framework/utils"

/**
 * A step taken because a seller's numbers slipped, or by our team (#129,
 * lifecycles §14). At most one is active (`ended_at` null) per seller. Rows
 * are the log the seller sees: every step has a reason, and an ended one
 * says why it ended.
 */
const SellerAction = model
  .define("seller_action", {
    id: model.id({ prefix: "sact" }).primaryKey(),
    seller_id: model.text(),
    level: model.enum(["warning", "restricted", "paused", "suspended"]),
    // Shown to the seller.
    reason: model.text(),
    // The metrics out of target and their rates when the step started: { [metric]: percent }
    slipped: model.json().nullable(),
    // "system" (daily job) or the admin user's id.
    started_by: model.text(),
    starts_at: model.dateTime(),
    ended_at: model.dateTime().nullable(),
    ended_by: model.text().nullable(),
    ended_reason: model.text().nullable(),
    // One appeal per step.
    appeal_status: model.enum(["open", "accepted", "rejected"]).nullable(),
    appeal_text: model.text().nullable(),
    appealed_at: model.dateTime().nullable(),
    appeal_note: model.text().nullable(),
    appeal_decided_by: model.text().nullable(),
    appeal_decided_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["seller_id"], unique: true, where: "deleted_at IS NULL AND ended_at IS NULL" },
    { on: ["seller_id", "starts_at"] },
    { on: ["appeal_status"] },
  ])

export default SellerAction
