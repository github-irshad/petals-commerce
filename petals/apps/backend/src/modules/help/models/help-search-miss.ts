import { model } from "@medusajs/framework/utils"

/** A Help search that found nothing (#112), counted per query, so the admin can add the missing answer. */
const HelpSearchMiss = model
  .define("help_search_miss", {
    id: model.id({ prefix: "hsm" }).primaryKey(),
    audience: model.enum(["seller", "shopper"]).default("seller"),
    // Lowercased, trimmed, at most 80 characters
    query: model.text(),
    count: model.number().default(1),
    last_at: model.dateTime(),
  })
  .indexes([{ on: ["audience", "query"], unique: true }])

export default HelpSearchMiss
