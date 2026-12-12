import { model } from "@medusajs/framework/utils"

/**
 * A one-time code emailed to a seller user to prove they own the email
 * (board #201). Only a keyed hash of the code is stored. A code works once,
 * for 10 minutes, and for 5 wrong tries at most.
 */
const SellerEmailCode = model
  .define("seller_email_code", {
    id: model.id({ prefix: "secode" }).primaryKey(),
    seller_user_id: model.text(),
    code_hash: model.text(),
    expires_at: model.dateTime(),
    attempts: model.number().default(0),
    used_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["seller_user_id", "created_at"] }])

export default SellerEmailCode
