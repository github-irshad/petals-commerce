import { model } from "@medusajs/framework/utils"

/**
 * One device a shopper is signed in on (#206). The token carries this id;
 * when the row is gone (signed out, pushed out by the cap, account erased)
 * the token stops working. Only a device label such as "Chrome on Android"
 * is kept, never the full browser string or an IP address.
 */
const ShopperSession = model
  .define("shopper_session", {
    id: model.id({ prefix: "shs" }).primaryKey(),
    auth_identity_id: model.text(),
    customer_id: model.text(),
    device: model.text(),
    signed_in_at: model.dateTime(),
    last_seen_at: model.dateTime(),
    // When the token itself runs out.
    expires_at: model.dateTime(),
  })
  .indexes([{ on: ["auth_identity_id", "signed_in_at"] }, { on: ["customer_id"] }, { on: ["expires_at"] }])

export default ShopperSession
