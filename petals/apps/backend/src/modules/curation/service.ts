import { MedusaService } from "@medusajs/framework/utils"
import ProductCuration from "./models/product-curation"

class CurationModuleService extends MedusaService({ ProductCuration }) {}

export default CurationModuleService
