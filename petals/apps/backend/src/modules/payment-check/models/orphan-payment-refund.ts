import { model } from "@medusajs/framework/utils"

/**
 * A payment the provider captured that has no order on our side (#208), and
 * what we did about it. One row per provider payment (unique), written
 * BEFORE the refund is asked for: the row is the refund's idempotency key,
 * so two runs can never both refund the same payment. Listed in admin under
 * Payment refunds.
 */
const OrphanPaymentRefund = model
  .define("orphan_payment_refund", {
    id: model.id({ prefix: "oprf" }).primaryKey(),
    // Payment provider, e.g. "razorpay" (ADR-003: more can be added).
    provider: model.text(),
    provider_payment_id: model.text(),
    provider_order_id: model.text().nullable(),
    // Our payment session the provider order was made for.
    payment_session_id: model.text().nullable(),
    // Known only while the session exists: Medusa hard-deletes a bag's replaced payment sessions.
    cart_id: model.text().nullable(),
    // Smallest currency unit (paise): what we refund.
    amount: model.number(),
    currency: model.text(),
    // Why it had no order, in plain words.
    reason: model.text(),
    status: model.enum(["pending", "refunded", "failed"]).default("pending"),
    // Set once the provider accepted the refund (EC-297): "pending" with it set is on the way, waiting for the provider to pay it.
    provider_refund_id: model.text().nullable(),
    provider_checked_at: model.dateTime().nullable(),
    // How many refunds for this row failed at the provider after it accepted them: each next one gets a new key.
    rounds: model.number().default(0),
    error: model.text().nullable(),
    attempts: model.number().default(0),
  })
  .indexes([
    { on: ["provider", "provider_payment_id"], unique: true },
    { on: ["status", "created_at"] },
    { on: ["provider_refund_id"] },
  ])

export default OrphanPaymentRefund
