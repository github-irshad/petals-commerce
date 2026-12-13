import { model } from "@medusajs/framework/utils"

/**
 * A published version of a policy text (PRD §5 "Rules in force at order
 * time"): shopper terms, privacy, returns, shipping, seller agreement.
 * Rows are never edited; a change is a new version with its own
 * effective_from. The content hash proves which text someone accepted.
 */
const PolicyVersion = model
  .define("policy_version", {
    id: model.id({ prefix: "pver" }).primaryKey(),
    type: model.enum(["shopper_terms", "privacy", "returns", "shipping", "seller_agreement"]),
    version: model.text(),
    effective_from: model.dateTime(),
    content: model.text(),
    content_hash: model.text(),
  })
  .indexes([
    { on: ["type", "version"], unique: true, where: "deleted_at IS NULL" },
    { on: ["type", "effective_from"] },
  ])

export default PolicyVersion
