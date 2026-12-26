import { model } from "@medusajs/framework/utils"

/**
 * One version of the seller fee table (#119, PRD §5 "Rules in force at order
 * time"): the commission and fixed fee per category and price band. Rows are
 * never edited; a change is a new version with its own effective_from. The
 * shape of `rules` is FeeRules in src/lib/fees.ts. Until the first version is
 * published the launch fees in that file apply.
 */
const FeeVersion = model
  .define("fee_version", {
    id: model.id({ prefix: "feev" }).primaryKey(),
    effective_from: model.dateTime(),
    rules: model.json(),
    note: model.text().nullable(),
    created_by: model.text(),
  })
  .indexes([{ on: ["effective_from"], unique: true, where: "deleted_at IS NULL" }])

export default FeeVersion
