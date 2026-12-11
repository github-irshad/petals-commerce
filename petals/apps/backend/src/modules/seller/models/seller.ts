import { model } from "@medusajs/framework/utils"
import SellerUser from "./seller-user"

/**
 * A seller on the marketplace (backend-schema §3.3). Products, stock
 * locations and orders link to it; a seller user sees only its own data.
 * KYC, bank, documents and agreements are added in Seller S1.
 */
const Seller = model
  .define("seller", {
    id: model.id({ prefix: "sel" }).primaryKey(),
    handle: model.text().unique(),
    display_name: model.text(),
    legal_name: model.text().nullable(),
    city: model.text().nullable(),
    // ISO 3166-2 state code without "IN-", e.g. "KL" (used for GST later)
    state: model.text().nullable(),
    status: model
      .enum(["draft", "submitted", "in_review", "needs_changes", "approved", "restricted", "paused", "suspended"])
      .default("draft"),
    users: model.hasMany(() => SellerUser, { mappedBy: "seller" }),
  })
  .indexes([{ on: ["status"] }])

export default Seller
