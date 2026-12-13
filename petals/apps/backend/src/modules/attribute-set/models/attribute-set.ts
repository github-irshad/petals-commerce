import { model } from "@medusajs/framework/utils"
import Attribute from "./attribute"

/**
 * A named group of attributes for a kind of product (apparel, footwear…).
 * Linked to product categories; a category without its own set uses its
 * nearest parent's. No product attribute is hard-coded (CLAUDE.md).
 */
const AttributeSet = model.define("attribute_set", {
  id: model.id({ prefix: "aset" }).primaryKey(),
  handle: model.text().unique(),
  name: model.text(),
  description: model.text().nullable(),
  // Products in this set need a lab test report before review (#85)
  requires_lab_report: model.boolean().default(false),
  // Stock is counted batch by batch, first-expiry-first-out (#110)
  tracks_batches: model.boolean().default(false),
  // A batch with less shelf life left than this comes off sale (#110)
  min_shelf_life_months: model.number().default(6),
  attributes: model.hasMany(() => Attribute, { mappedBy: "attribute_set" }),
})

export default AttributeSet
