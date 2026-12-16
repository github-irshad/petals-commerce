import { Module } from "@medusajs/framework/utils"
import ShopperAuthModuleService from "./service"

export const SHOPPER_AUTH_MODULE = "shopper_auth"

export default Module(SHOPPER_AUTH_MODULE, { service: ShopperAuthModuleService })
