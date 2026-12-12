import { model } from "@medusajs/framework/utils"
import Seller from "./seller"

/**
 * A KYC document uploaded at sign-up (step 4). The file lives encrypted in
 * the private bucket under a generated key; the original file name is never
 * used. A new upload of the same type replaces the previous one.
 */
const SellerDocument = model
  .define("seller_document", {
    id: model.id({ prefix: "sdoc" }).primaryKey(),
    type: model.enum([
      "gst_certificate",
      "pan_card",
      "cancelled_cheque",
      "brand_authorisation",
      "cosmetic_licence",
    ]),
    file_key: model.text(),
    mime_type: model.text(),
    size_bytes: model.number(),
    sha256: model.text(),
    status: model.enum(["uploaded", "accepted", "rejected", "replaced"]).default("uploaded"),
    review_note: model.text().nullable(),
    reviewed_by: model.text().nullable(),
    reviewed_at: model.dateTime().nullable(),
    seller: model.belongsTo(() => Seller, { mappedBy: "documents" }),
  })
  .indexes([{ on: ["seller_id", "type", "status"] }])

export default SellerDocument
