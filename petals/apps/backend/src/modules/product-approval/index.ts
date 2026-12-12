import { Module } from "@medusajs/framework/utils"
import ProductApprovalModuleService from "./service"

export const PRODUCT_APPROVAL_MODULE = "product_approval"

export default Module(PRODUCT_APPROVAL_MODULE, {
  service: ProductApprovalModuleService,
})
