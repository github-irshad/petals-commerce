import { model } from "@medusajs/framework/utils"

/** Each seller's document prefix (KL01), assigned at its first invoice and kept for every year (#90). */
const InvoicePrefix = model
  .define("invoice_prefix", {
    id: model.id({ prefix: "ipfx" }).primaryKey(),
    seller_id: model.text(),
    prefix: model.text(),
  })
  .indexes([
    { on: ["seller_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["prefix"], unique: true, where: "deleted_at IS NULL" },
  ])

export default InvoicePrefix
