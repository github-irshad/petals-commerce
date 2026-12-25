import { model } from "@medusajs/framework/utils"

/**
 * A GST credit note against one invoice (#90): the only way to correct or
 * reduce an issued invoice (returns, RTO, price corrections). Its own
 * series per seller and year (KL01C/2627/00001). Frozen like the invoice.
 */
const CreditNote = model
  .define("credit_note", {
    id: model.id({ prefix: "crn" }).primaryKey(),
    invoice_id: model.text(),
    seller_id: model.text(),
    order_id: model.text(),
    number: model.text(),
    financial_year: model.text(),
    sequence: model.number(),
    note_date: model.text(),
    issued_at: model.dateTime(),
    reason: model.text(),
    // What it was issued for (e.g. a return id), so the same source credits once.
    source_id: model.text().nullable(),
    taxable_value: model.bigNumber(),
    tax_total: model.bigNumber(),
    total: model.bigNumber(),
    content: model.json(),
    file_key: model.text().nullable(),
  })
  .indexes([
    { on: ["invoice_id"] },
    { on: ["seller_id", "number"], unique: true, where: "deleted_at IS NULL" },
    { on: ["source_id"], unique: true, where: "deleted_at IS NULL AND source_id IS NOT NULL" },
  ])

export default CreditNote
