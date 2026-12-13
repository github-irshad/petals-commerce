import { Module } from "@medusajs/framework/utils"
import ProductBrandModuleService from "./service"

export const PRODUCT_BRAND_MODULE = "product_brand"

export default Module(PRODUCT_BRAND_MODULE, { service: ProductBrandModuleService })
