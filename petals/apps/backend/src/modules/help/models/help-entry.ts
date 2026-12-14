import { model } from "@medusajs/framework/utils"

/**
 * One help text (board #112), editable by the admin without a deploy:
 * - a "tip": the short text behind a "?" next to a field, found by its key
 *   (e.g. "hsn", "tcs", "rto");
 * - a "faq": a question and answer shown at the bottom of the pages listed
 *   in `pages` (e.g. ["products", "add-product"]) and in the Help search.
 * `locale` is "en" today; Malayalam ("ml") rows can be added later, with
 * English as the fallback. `audience` keeps seller and shopper help apart.
 */
const HelpEntry = model
  .define("help_entry", {
    id: model.id({ prefix: "help" }).primaryKey(),
    kind: model.enum(["tip", "faq"]),
    audience: model.enum(["seller", "shopper"]).default("seller"),
    locale: model.text().default("en"),
    // Tips only: the stable key the page asks for
    key: model.text().nullable(),
    // Page tags an FAQ shows on
    pages: model.json().nullable(),
    // Tip title, or the FAQ question
    title: model.text(),
    body: model.text(),
    rank: model.number().default(0),
    is_published: model.boolean().default(true),
    // How many times sellers opened this FAQ
    opened_count: model.number().default(0),
  })
  .indexes([
    { on: ["kind", "audience", "locale"] },
    { on: ["key", "audience", "locale"], unique: true, where: "key IS NOT NULL" },
  ])

export default HelpEntry
