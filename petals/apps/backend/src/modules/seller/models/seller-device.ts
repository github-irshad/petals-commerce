import { model } from "@medusajs/framework/utils"

/**
 * A browser a seller has used Seller Centre from (board #130), to spot a
 * suspended seller signing up again. Only a keyed hash of a random id we
 * set in an HTTP-only cookie; nothing about the device itself.
 */
const SellerDevice = model
  .define("seller_device", {
    id: model.id({ prefix: "sdev" }).primaryKey(),
    seller_id: model.text(),
    device_hash: model.text(),
  })
  .indexes([{ on: ["seller_id", "device_hash"], unique: true }, { on: ["device_hash"] }])

export default SellerDevice
