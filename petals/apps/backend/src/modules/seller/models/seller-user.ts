import { model } from "@medusajs/framework/utils"
import Seller from "./seller"

/**
 * A person who signs in to Seller Centre for one seller (auth actor type
 * "seller"). Their auth identity's app_metadata holds this record's id.
 */
const SellerUser = model.define("seller_user", {
  id: model.id({ prefix: "selu" }).primaryKey(),
  email: model.text().unique(),
  name: model.text().nullable(),
  phone: model.text().nullable(),
  role: model.enum(["owner", "staff"]).default("owner"),
  status: model.enum(["invited", "active", "disabled"]).default("invited"),
  seller: model.belongsTo(() => Seller, { mappedBy: "users" }),
})

export default SellerUser
