import { model } from "@medusajs/framework/utils"
import Seller from "./seller"

/** A seller's pickup or registered address (sign-up step 2). */
const SellerAddress = model.define("seller_address", {
  id: model.id({ prefix: "sadr" }).primaryKey(),
  type: model.enum(["pickup", "registered"]),
  contact_name: model.text(),
  phone: model.text(),
  address_1: model.text(),
  address_2: model.text().nullable(),
  landmark: model.text().nullable(),
  city: model.text(),
  state: model.text(),
  pincode: model.text(),
  is_default: model.boolean().default(false),
  seller: model.belongsTo(() => Seller, { mappedBy: "addresses" }),
})

export default SellerAddress
