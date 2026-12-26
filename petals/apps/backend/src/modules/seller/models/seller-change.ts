import { model } from "@medusajs/framework/utils"

/**
 * A change an approved seller asks for that our team checks first (board
 * #131, lifecycles §13): a new bank account, new business details, or
 * closing the account. Until it is approved the seller's current details
 * stay in force, so invoices and payouts never use unchecked ones.
 * One waiting request per kind; decided rows are kept as the record.
 *
 * `details` never holds a full account number or GSTIN: the bank account is
 * its (inactive) seller_bank_account row, the GSTIN is encrypted.
 */
const SellerChange = model
  .define("seller_change", {
    id: model.id({ prefix: "schg" }).primaryKey(),
    seller_id: model.text(),
    kind: model.enum(["bank", "business", "close"]),
    status: model.enum(["pending", "approved", "rejected", "cancelled"]).default("pending"),
    details: model.json(),
    // The seller user who asked, and who decided (admin user, or the seller user who cancelled).
    requested_by: model.text(),
    decided_by: model.text().nullable(),
    decided_at: model.dateTime().nullable(),
    // Why it was refused; shown to the seller.
    decision_note: model.text().nullable(),
  })
  .indexes([
    { on: ["seller_id", "kind"], unique: true, where: "deleted_at IS NULL AND status = 'pending'" },
    { on: ["seller_id", "created_at"] },
    { on: ["status", "created_at"] },
  ])

export default SellerChange
