import { MedusaService } from "@medusajs/framework/utils"
import OrphanPaymentRefund from "./models/orphan-payment-refund"

class PaymentCheckModuleService extends MedusaService({ OrphanPaymentRefund }) {}

export default PaymentCheckModuleService
