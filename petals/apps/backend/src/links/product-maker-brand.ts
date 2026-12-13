import ProductModule from "@medusajs/medusa/product"
import { defineLink } from "@medusajs/framework/utils"
import ProductBrandModule from "../modules/product-brand"

// Many products share one maker's brand; each product has at most one (#204).
export default defineLink({ linkable: ProductModule.linkable.product, isList: true }, ProductBrandModule.linkable.productBrand)
