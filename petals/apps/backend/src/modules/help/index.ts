import { Module } from "@medusajs/framework/utils"
import HelpModuleService from "./service"

export const HELP_MODULE = "help"

export default Module(HELP_MODULE, { service: HelpModuleService })
