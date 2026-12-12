import { MedusaService } from "@medusajs/framework/utils"
import Seller from "./models/seller"
import SellerAddress from "./models/seller-address"
import SellerBankAccount from "./models/seller-bank-account"
import SellerCheck from "./models/seller-check"
import SellerDocument from "./models/seller-document"
import SellerUser from "./models/seller-user"

class SellerModuleService extends MedusaService({
  Seller,
  SellerUser,
  SellerAddress,
  SellerBankAccount,
  SellerDocument,
  SellerCheck,
}) {}

export default SellerModuleService
