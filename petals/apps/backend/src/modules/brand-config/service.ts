import { MedusaService } from "@medusajs/framework/utils"
import BrandConfig from "./models/brand-config"

class BrandConfigModuleService extends MedusaService({
  BrandConfig,
}) {}

export default BrandConfigModuleService
