import { MedusaService } from "@medusajs/framework/utils"
import ProductCuration from "./models/product-curation"
import ProductLabReport from "./models/product-lab-report"

class CurationModuleService extends MedusaService({ ProductCuration, ProductLabReport }) {}

export default CurationModuleService
