import { model } from "@medusajs/framework/utils"

/**
 * Money going back for one package (#44 cancellations, #45 returns, #268
 * paid packages that never arrived; lifecycles §7). One row each (unique on kind +
 * source), written BEFORE the provider is asked, and its id is the refund's
 * idempotency key at Medusa's payment module, so a retry never refunds twice.
 *
 * Online payments: refunded on the checkout order's payment (ADR-007), capped
 * by the package's payment allocation. COD: nothing was paid for a cancelled
 * package (no row); a returned COD package gets `pending_payout` with the
 * shopper's UPI ID (encrypted, ADR-005 style) until ops marks it paid.
 */
const PackageRefund = model
  .define("package_refund", {
    id: model.id({ prefix: "prfd" }).primaryKey(),
    order_id: model.text(),
    order_group_id: model.text(),
    customer_id: model.text().nullable(),
    kind: model.enum(["cancellation", "return", "undelivered"]),
    // The package_cancellation, return_request or package_shipment id.
    source_id: model.text(),
    method: model.enum(["original", "upi"]),
    // Rupees, like Medusa amounts.
    amount: model.bigNumber(),
    currency_code: model.text(),
    // How the amount was worked out (RefundRecord in src/lib/who-pays.ts, #267); null when the whole amount is due or on older refunds.
    breakdown: model.json().nullable(),
    // The Medusa payment on the checkout order (online only).
    payment_id: model.text().nullable(),
    status: model.enum(["pending", "processing", "refunded", "failed", "pending_payout"]).default("pending"),
    medusa_refund_id: model.text().nullable(),
    // The provider's refund, once accepted (EC-297). "processing" with it set: on the way, waiting for the provider to pay it.
    provider_refund_id: model.text().nullable(),
    provider_checked_at: model.dateTime().nullable(),
    // How many refunds for this row failed at the provider after it accepted them: each next one gets a new key.
    rounds: model.number().default(0),
    // COD payouts: the UPI ID, encrypted; last 4 for display.
    upi_encrypted: model.text().nullable(),
    upi_last4: model.text().nullable(),
    payout_reference: model.text().nullable(),
    attempts: model.number().default(0),
    error: model.text().nullable(),
    refunded_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["kind", "source_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["order_id"] },
    { on: ["provider_refund_id"] },
    { on: ["status", "updated_at"] },
  ])

export default PackageRefund
