import { model } from "@medusajs/framework/utils"

/**
 * One version of the money rules (#266): who pays for coupons, and so on.
 * Like `fee_version`, rows are never edited; a change is a new version with
 * its own effective_from. The shape of `rules` is MoneyRules in
 * src/lib/money-rules.ts, which also holds the rules in force until the
 * first version is published.
 */
const MoneyRuleVersion = model
  .define("money_rule_version", {
    id: model.id({ prefix: "monv" }).primaryKey(),
    effective_from: model.dateTime(),
    rules: model.json(),
    note: model.text().nullable(),
    created_by: model.text(),
  })
  .indexes([{ on: ["effective_from"], unique: true, where: "deleted_at IS NULL" }])

export default MoneyRuleVersion
