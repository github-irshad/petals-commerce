import { model } from "@medusajs/framework/utils"

/**
 * One version of the targets sellers must keep (#129). Rows are never
 * edited: a change is a new row and the newest is in force. `rules` is
 * HealthRules in src/lib/seller-health/rules.ts; its defaults apply until
 * the first row.
 */
const SellerStandard = model
  .define("seller_standard", {
    id: model.id({ prefix: "sstd" }).primaryKey(),
    rules: model.json(),
    created_by: model.text(),
  })
  .indexes([{ on: ["created_at"] }])

export default SellerStandard
