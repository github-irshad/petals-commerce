import { Module } from "@medusajs/framework/utils"
import OrderCareModuleService from "./service"

/** After-sale care for packages: cancellations and refunds (#44), returns (#45). */
export const ORDER_CARE_MODULE = "order_care"

export default Module(ORDER_CARE_MODULE, { service: OrderCareModuleService })
