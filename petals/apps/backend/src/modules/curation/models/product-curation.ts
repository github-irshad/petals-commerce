import { model } from "@medusajs/framework/utils"

/**
 * Mike's curation of a product (board #84), shown on the product page:
 * the Mike's pick badge, "Why Mike picked it", the size and fit note and
 * size guide, "Pairs well with", returnable and ships-in days. One per
 * product, linked 1–1. Set by the admin; sellers can't change it.
 */
const ProductCuration = model
  .define("product_curation", {
    id: model.id({ prefix: "cur" }).primaryKey(),
    is_mikes_pick: model.boolean().default(false),
    // Short note under "Why Mike picked it" (max 160 characters)
    why_picked: model.text().nullable(),
    // e.g. "Runs small. Order one size up."
    size_fit_note: model.text().nullable(),
    // { columns: string[], rows: string[][] }, e.g. Size | Bust | Length
    size_guide: model.json().nullable(),
    // Up to 6 product ids, in display order
    pairs_with_product_ids: model.json().nullable(),
    returnable: model.boolean().default(true),
    // Business days from order to handover to the courier
    ships_in_days: model.number().default(3),
  })
  .indexes([{ on: ["is_mikes_pick"] }])

export default ProductCuration
