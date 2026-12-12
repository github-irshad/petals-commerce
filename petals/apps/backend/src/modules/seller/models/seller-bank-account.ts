import { model } from "@medusajs/framework/utils"
import Seller from "./seller"

/**
 * Where payouts go (sign-up step 3). The account number is encrypted;
 * only the last 4 digits are readable. Verified by the admin (manual at
 * launch); changing it later sends payouts back to review.
 */
const SellerBankAccount = model.define("seller_bank_account", {
  id: model.id({ prefix: "sbank" }).primaryKey(),
  account_holder: model.text(),
  account_number_encrypted: model.text(),
  account_number_hash: model.text(),
  account_last4: model.text(),
  ifsc: model.text(),
  is_active: model.boolean().default(true),
  seller: model.belongsTo(() => Seller, { mappedBy: "bank_accounts" }),
})

export default SellerBankAccount
