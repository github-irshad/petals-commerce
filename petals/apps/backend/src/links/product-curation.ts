import ProductModule from "@medusajs/medusa/product"
import { defineLink } from "@medusajs/framework/utils"
import CurationModule from "../modules/curation"

// Each product has one curation record (board #84).
export default defineLink(ProductModule.linkable.product, CurationModule.linkable.productCuration)
