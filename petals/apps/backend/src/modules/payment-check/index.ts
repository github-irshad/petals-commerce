import { Module } from "@medusajs/framework/utils"
import PaymentCheckModuleService from "./service"

/** Checks on payments that have no order (#208). */
export const PAYMENT_CHECK_MODULE = "payment_check"

export default Module(PAYMENT_CHECK_MODULE, { service: PaymentCheckModuleService })
