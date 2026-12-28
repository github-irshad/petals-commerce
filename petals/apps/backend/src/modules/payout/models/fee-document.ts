import { model } from "@medusajs/framework/utils"

/**
 * Our own GST invoice to a seller for one month's fees, or a credit note
 * against one (#123). We are the supplier. Frozen once issued: a database
 * trigger refuses any change, and a correction is a credit note. `content` is
 * everything printed, so the PDF is made from it on request, the same each time.
 */
const FeeDocument = model
  .define("fee_document", {
    id: model.id({ prefix: "fdoc" }).primaryKey(),
    seller_id: model.text(),
    type: model.enum(["invoice", "credit_note"]),
    // The month (India, YYYY-MM) its fees were charged or given back.
    month: model.text(),
    // Credit notes: the invoice it corrects.
    invoice_id: model.text().nullable(),
    number: model.text(),
    financial_year: model.text(),
    sequence: model.number(),
    date: model.text(),
    taxable_value: model.bigNumber(),
    tax_total: model.bigNumber(),
    total: model.bigNumber(),
    content: model.json(),
    // The seller's GSTIN as it was, encrypted (ADR-005); decrypted only to print.
    buyer_gstin_encrypted: model.text().nullable(),
    // The admin who credited it; null when the monthly run issued it.
    created_by: model.text().nullable(),
    idempotency_key: model.text(),
  })
  .indexes([
    { on: ["idempotency_key"], unique: true, where: "deleted_at IS NULL" },
    // Our own series: one per type and financial year.
    { on: ["number"], unique: true, where: "deleted_at IS NULL" },
    { on: ["seller_id", "month"] },
    { on: ["invoice_id"] },
  ])

export default FeeDocument
