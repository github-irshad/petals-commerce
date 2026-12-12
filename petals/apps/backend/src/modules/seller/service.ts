import { MedusaService } from "@medusajs/framework/utils"
import Seller from "./models/seller"
import SellerAddress from "./models/seller-address"
import SellerBankAccount from "./models/seller-bank-account"
import SellerUser from "./models/seller-user"

class SellerModuleService extends MedusaService({
  Seller,
  SellerUser,
  SellerAddress,
  SellerBankAccount,
}) {}

export default SellerModuleService
