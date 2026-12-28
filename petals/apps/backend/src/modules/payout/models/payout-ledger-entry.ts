import { model } from "@medusajs/framework/utils"
import { LEDGER_TYPES } from "../types"

/**
 * One amount we owe a seller (+) or they owe us (−), in ₹ (#121). Append-only:
 * an amount is never changed or deleted, a correction is a new row. Only
 * `payout_id` is set later, once, when a payout pays the row. Each payout adds
 * its own negative row, so the rows of a paid payout add up to zero.
 */
const PayoutLedgerEntry = model
  .define("payout_ledger_entry", {
    id: model.id({ prefix: "ple" }).primaryKey(),
    seller_id: model.text(),
    // The seller order; null for a payout and for an adjustment about no one order.
    order_id: model.text().nullable(),
    type: model.enum([...LEDGER_TYPES]),
    amount: model.bigNumber(),
    payout_id: model.text().nullable(),
    // Adjustments: why, shown to the seller on the statement.
    note: model.text().nullable(),
    // Adjustments: the admin who made it, and a key so a double click adds it once.
    created_by: model.text().nullable(),
    idempotency_key: model.text().nullable(),
  })
  .indexes([
    { on: ["seller_id", "payout_id"] },
    { on: ["order_id"] },
    { on: ["payout_id"] },
    { on: ["idempotency_key"], unique: true, where: "idempotency_key IS NOT NULL AND deleted_at IS NULL" },
  ])

export default PayoutLedgerEntry
