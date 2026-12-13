import { MedusaService } from "@medusajs/framework/utils"
import ProductDeclaration from "./models/product-declaration"

class ComplianceModuleService extends MedusaService({ ProductDeclaration }) {}

export default ComplianceModuleService
