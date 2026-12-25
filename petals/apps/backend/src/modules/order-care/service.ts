import { MedusaService } from "@medusajs/framework/utils"
import PackageCancellation from "./models/package-cancellation"
import PackageRefund from "./models/package-refund"
import ReturnRequest from "./models/return-request"
import ReturnItem from "./models/return-item"
import ReturnPhoto from "./models/return-photo"

class OrderCareModuleService extends MedusaService({ PackageCancellation, PackageRefund, ReturnRequest, ReturnItem, ReturnPhoto }) {}

export default OrderCareModuleService
