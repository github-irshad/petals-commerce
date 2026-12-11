import { Module } from "@medusajs/framework/utils"
import BrandConfigModuleService from "./service"

export const BRAND_CONFIG_MODULE = "brand_config"

export default Module(BRAND_CONFIG_MODULE, {
  service: BrandConfigModuleService,
})
