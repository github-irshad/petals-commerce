import { Module } from "@medusajs/framework/utils"
import ShopperMessagesModuleService from "./service"

export const SHOPPER_MESSAGES_MODULE = "shopper_messages"

export default Module(SHOPPER_MESSAGES_MODULE, { service: ShopperMessagesModuleService })
