import { model } from "@medusajs/framework/utils"
import AttributeSet from "./attribute-set"
import AttributeValue from "./attribute-value"

/** One attribute in a set, e.g. Fabric (select) or Volume (number, ml). */
const Attribute = model
  .define("attribute", {
    id: model.id({ prefix: "attr" }).primaryKey(),
    code: model.text(),
    label: model.text(),
    type: model.enum(["text", "number", "boolean", "select", "multi_select"]),
    options: model.json().nullable(),
    unit: model.text().nullable(),
    is_required: model.boolean().default(false),
    is_filterable: model.boolean().default(false),
    // Used as a Medusa product option (size, shade, volume) instead of a value
    is_variant_axis: model.boolean().default(false),
    rank: model.number().default(0),
    attribute_set: model.belongsTo(() => AttributeSet, { mappedBy: "attributes" }),
    values: model.hasMany(() => AttributeValue, { mappedBy: "attribute" }),
  })
  .indexes([{ on: ["attribute_set_id", "code"], unique: true, where: "deleted_at IS NULL" }])

export default Attribute
