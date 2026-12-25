import { Module } from "@medusajs/framework/utils"
import PackageTrackingModuleService from "./service"

/** Package shipping and tracking (#91): courier details, package status and the normalised delivery event log. */
export const PACKAGE_TRACKING_MODULE = "package_tracking"

export default Module(PACKAGE_TRACKING_MODULE, { service: PackageTrackingModuleService })
