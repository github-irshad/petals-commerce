import { model } from "@medusajs/framework/utils"

/**
 * A seller's running document series for one Indian financial year (#90):
 * one row per seller, year and document type. `last_number` is moved only
 * by InvoicingModuleService.issue, in the same transaction as the document,
 * so numbers are gap-free and never used twice.
 */
const InvoiceSeries = model
  .define("invoice_series", {
    id: model.id({ prefix: "iser" }).primaryKey(),
    seller_id: model.text(),
    financial_year: model.text(),
    doc_type: model.enum(["invoice", "credit_note"]),
    prefix: model.text(),
    last_number: model.number().default(0),
  })
  .indexes([{ on: ["seller_id", "financial_year", "doc_type"], unique: true, where: "deleted_at IS NULL" }])

export default InvoiceSeries
