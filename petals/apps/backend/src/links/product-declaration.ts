import ProductModule from "@medusajs/medusa/product"
import { defineLink } from "@medusajs/framework/utils"
import ComplianceModule from "../modules/compliance"

// Each product has one Legal Metrology declaration (board #29).
export default defineLink(ProductModule.linkable.product, ComplianceModule.linkable.productDeclaration)
