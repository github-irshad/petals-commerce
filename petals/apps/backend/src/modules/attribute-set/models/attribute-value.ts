import { model } from "@medusajs/framework/utils"
import Attribute from "./attribute"

/** A product's value for one attribute. Linked to the product (module link). */
const AttributeValue = model.define("attribute_value", {
  id: model.id({ prefix: "aval" }).primaryKey(),
  // string, number, boolean or string[] depending on the attribute type
  value: model.json(),
  attribute: model.belongsTo(() => Attribute, { mappedBy: "values" }),
})

export default AttributeValue
