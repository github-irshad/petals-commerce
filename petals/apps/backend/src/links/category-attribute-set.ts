import ProductModule from "@medusajs/medusa/product"
import { defineLink } from "@medusajs/framework/utils"
import AttributeSetModule from "../modules/attribute-set"

// Many categories can share one attribute set; each category has at most one.
export default defineLink(
  { linkable: ProductModule.linkable.productCategory, isList: true },
  AttributeSetModule.linkable.attributeSet
)
