import { MedusaService } from "@medusajs/framework/utils"
import SellerAction from "./models/seller-action"
import SellerMetric from "./models/seller-metric"
import SellerStandard from "./models/seller-standard"

class SellerHealthModuleService extends MedusaService({ SellerMetric, SellerAction, SellerStandard }) {}

export default SellerHealthModuleService
