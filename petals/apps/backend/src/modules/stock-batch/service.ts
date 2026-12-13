import { MedusaService } from "@medusajs/framework/utils"
import Batch from "./models/batch"

class StockBatchModuleService extends MedusaService({ Batch }) {}

export default StockBatchModuleService
