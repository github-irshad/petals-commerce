import ProductModule from "@medusajs/medusa/product"
import { defineLink } from "@medusajs/framework/utils"
import CurationModule from "../modules/curation"

// Each skin or hair care product has one lab test report (board #85).
export default defineLink(ProductModule.linkable.product, CurationModule.linkable.productLabReport)
