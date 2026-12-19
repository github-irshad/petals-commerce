import { model } from "@medusajs/framework/utils"

/**
 * A one-time code emailed to a shopper to prove they own an email they
 * added (board #34). Bound to that exact email; only a keyed hash of the
 * code is stored. A code works once, for 10 minutes, and for 5 wrong tries.
 */
const ShopperEmailCode = model
  .define("shopper_email_code", {
    id: model.id({ prefix: "shecode" }).primaryKey(),
    customer_id: model.text(),
    email: model.text(),
    code_hash: model.text(),
    expires_at: model.dateTime(),
    attempts: model.number().default(0),
    used_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["customer_id", "created_at"] }])

export default ShopperEmailCode
