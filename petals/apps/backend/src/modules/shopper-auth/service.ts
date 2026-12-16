import { MedusaService } from "@medusajs/framework/utils"
import PhoneOtp from "./models/phone-otp"

class ShopperAuthModuleService extends MedusaService({ PhoneOtp }) {}

export default ShopperAuthModuleService
