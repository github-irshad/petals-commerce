import { Module } from "@medusajs/framework/utils"
import SellerHealthModuleService from "./service"

export const SELLER_HEALTH_MODULE = "seller_health"

export default Module(SELLER_HEALTH_MODULE, { service: SellerHealthModuleService })
