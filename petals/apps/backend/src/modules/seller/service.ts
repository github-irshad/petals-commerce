import { MedusaService } from "@medusajs/framework/utils"
import Seller from "./models/seller"
import SellerAddress from "./models/seller-address"
import SellerAgreement from "./models/seller-agreement"
import SellerBankAccount from "./models/seller-bank-account"
import SellerChange from "./models/seller-change"
import SellerCheck from "./models/seller-check"
import SellerContactChange from "./models/seller-contact-change"
import SellerDevice from "./models/seller-device"
import SellerDocument from "./models/seller-document"
import SellerEmailCode from "./models/seller-email-code"
import SellerUser from "./models/seller-user"

class SellerModuleService extends MedusaService({
  Seller,
  SellerUser,
  SellerAddress,
  SellerBankAccount,
  SellerDevice,
  SellerDocument,
  SellerChange,
  SellerCheck,
  SellerContactChange,
  SellerEmailCode,
  SellerAgreement,
}) {}

export default SellerModuleService
