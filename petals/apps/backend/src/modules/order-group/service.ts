import { MedusaService } from "@medusajs/framework/utils"
import OrderGroup from "./models/order-group"
import PaymentAllocation from "./models/payment-allocation"
import OrderTerms from "./models/order-terms"

class OrderGroupModuleService extends MedusaService({ OrderGroup, PaymentAllocation, OrderTerms }) {}

export default OrderGroupModuleService
