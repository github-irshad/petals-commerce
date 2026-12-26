import { model } from "@medusajs/framework/utils"

/**
 * A GST tax invoice for one package (seller order), in the seller's name
 * (#90). Issued when the seller prints it for the box or the package ships, then frozen: a database trigger
 * refuses any change except saving the PDF's key once. Corrections are
 * credit notes. `content` is everything printed (supplier, buyer, lines,
 * taxes, totals), so the PDF can be rebuilt exactly.
 */
const Invoice = model
  .define("invoice", {
    id: model.id({ prefix: "inv" }).primaryKey(),
    seller_id: model.text(),
    order_id: model.text(),
    order_group_id: model.text().nullable(),
    number: model.text(),
    financial_year: model.text(),
    sequence: model.number(),
    invoice_date: model.text(),
    issued_at: model.dateTime(),
    place_of_supply: model.text(),
    currency_code: model.text(),
    taxable_value: model.bigNumber(),
    tax_total: model.bigNumber(),
    total: model.bigNumber(),
    content: model.json(),
    // The encrypted PDF in private storage.
    file_key: model.text().nullable(),
  })
  .indexes([
    { on: ["order_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["seller_id", "number"], unique: true, where: "deleted_at IS NULL" },
  ])

export default Invoice
