import { MedusaService } from "@medusajs/framework/utils"
import OrderGroup from "./models/order-group"
import PaymentAllocation from "./models/payment-allocation"

class OrderGroupModuleService extends MedusaService({ OrderGroup, PaymentAllocation }) {}

export default OrderGroupModuleService
