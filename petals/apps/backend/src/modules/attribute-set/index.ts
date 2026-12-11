import { Module } from "@medusajs/framework/utils"
import AttributeSetModuleService from "./service"

export const ATTRIBUTE_SET_MODULE = "attribute_set"

export default Module(ATTRIBUTE_SET_MODULE, {
  service: AttributeSetModuleService,
})
