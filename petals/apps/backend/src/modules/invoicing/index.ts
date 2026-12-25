import { Module } from "@medusajs/framework/utils"
import InvoicingModuleService from "./service"

/** GST invoices and credit notes per package, in the seller's name (#90). */
export const INVOICING_MODULE = "invoicing"

export default Module(INVOICING_MODULE, { service: InvoicingModuleService })
