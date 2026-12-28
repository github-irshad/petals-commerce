import { model } from "@medusajs/framework/utils"
import { PAYOUT_STATUSES } from "../types"

/**
 * One payment to one seller (#121; lifecycles §10): everything on their ledger
 * that was due that day. At most one per seller and day (idempotency key), so a
 * run that starts twice pays once. The money itself goes through a payout
 * provider (src/lib/payouts/provider.ts); today that is our team, by hand.
 */
const Payout = model
  .define("payout", {
    id: model.id({ prefix: "payo" }).primaryKey(),
    seller_id: model.text(),
    // The run's day in India, YYYY-MM-DD.
    day: model.text(),
    amount: model.bigNumber(),
    orders: model.number(),
    status: model.enum([...PAYOUT_STATUSES]).default("scheduled"),
    provider: model.text(),
    // The bank account it goes to, as it was at the run.
    bank_account_id: model.text(),
    bank_last4: model.text(),
    // The bank's reference (UTR), once paid.
    reference: model.text().nullable(),
    // Why it failed.
    note: model.text().nullable(),
    paid_at: model.dateTime().nullable(),
    updated_by: model.text().nullable(),
    idempotency_key: model.text(),
  })
  .indexes([
    { on: ["idempotency_key"], unique: true, where: "deleted_at IS NULL" },
    { on: ["seller_id", "created_at"] },
    { on: ["status", "created_at"] },
  ])

export default Payout
