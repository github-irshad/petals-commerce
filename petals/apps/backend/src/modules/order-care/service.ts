import { MedusaService } from "@medusajs/framework/utils"
import PackageCancellation from "./models/package-cancellation"
import PackageRefund from "./models/package-refund"

class OrderCareModuleService extends MedusaService({ PackageCancellation, PackageRefund }) {}

export default OrderCareModuleService
