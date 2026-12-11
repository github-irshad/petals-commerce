import { MedusaService } from "@medusajs/framework/utils"
import Attribute from "./models/attribute"
import AttributeSet from "./models/attribute-set"
import AttributeValue from "./models/attribute-value"

class AttributeSetModuleService extends MedusaService({
  AttributeSet,
  Attribute,
  AttributeValue,
}) {}

export default AttributeSetModuleService
