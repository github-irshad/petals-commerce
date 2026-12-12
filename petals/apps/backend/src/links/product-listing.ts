import ProductModule from "@medusajs/medusa/product"
import { defineLink } from "@medusajs/framework/utils"
import ProductApprovalModule from "../modules/product-approval"

// Each product has one listing (approval status), backend-schema §4.1.
export default defineLink(ProductModule.linkable.product, ProductApprovalModule.linkable.listing)
