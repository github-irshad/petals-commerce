import { MedusaService } from "@medusajs/framework/utils"
import ProductBrand from "./models/product-brand"

class ProductBrandModuleService extends MedusaService({ ProductBrand }) {}

export default ProductBrandModuleService
