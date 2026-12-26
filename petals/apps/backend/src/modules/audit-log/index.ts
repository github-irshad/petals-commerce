import { Module } from "@medusajs/framework/utils"
import AuditLogModuleService from "./service"

/** Who did what: admin actions, price changes and refunds (#49). */
export const AUDIT_LOG_MODULE = "audit_log"

export default Module(AUDIT_LOG_MODULE, { service: AuditLogModuleService })
