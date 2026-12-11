import ProductModule from "@medusajs/medusa/product"
import { defineLink } from "@medusajs/framework/utils"
import AttributeSetModule from "../modules/attribute-set"

// A product has many attribute values; each value belongs to one product.
export default defineLink(ProductModule.linkable.product, {
  linkable: AttributeSetModule.linkable.attributeValue,
  isList: true,
  deleteCascade: true,
})
