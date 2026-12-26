import { model } from "@medusajs/framework/utils"
import Seller from "./seller"

/**
 * One verification decision about a seller (board #102, backend-schema §3.3).
 * Rows are append-only: a new decision adds a row and never edits an old
 * one, so the table is also the audit trail of who checked what and when.
 * The current state of a check is its latest row for the same subject.
 *
 * Manual at launch (method "manual", decided 12 Dec 2026). Automatic GSTIN,
 * PAN or bank checks (#98, #99) add rows with method "provider" later.
 *
 * type "decision" records the overall outcome (status "approved",
 * "changes_requested" or "rejected"); every other type uses "verified" or "rejected".
 */
const SellerCheck = model
  .define("seller_check", {
    id: model.id({ prefix: "schk" }).primaryKey(),
    type: model.enum(["email", "gstin", "pan", "bank_account", "document", "identity_call", "decision"]),
    // What was checked: user id (email), GSTIN/PAN lookup hash, bank account
    // id or document id. A changed value has a new subject, so it needs a
    // new check.
    subject_id: model.text().nullable(),
    status: model.enum(["verified", "rejected", "approved", "changes_requested"]),
    method: model.enum(["manual", "provider"]).default("manual"),
    provider_id: model.text().nullable(),
    result: model.json().nullable(),
    notes: model.text().nullable(),
    checked_by: model.text(),
    checked_at: model.dateTime(),
    seller: model.belongsTo(() => Seller, { mappedBy: "checks" }),
  })
  .indexes([{ on: ["seller_id", "type", "subject_id"] }])

export default SellerCheck
