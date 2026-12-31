import { model } from "@medusajs/framework/utils"

/**
 * The contact, website and MSME number shoppers saw before and after a
 * seller changed them (EC-305). Kept so our team can look back, and so the
 * repeat-account check still knows a phone or email a seller has replaced.
 * Rows are only added. `before` and `after` are { contact, website, msme_number }.
 */
const SellerContactChange = model
  .define("seller_contact_change", {
    id: model.id({ prefix: "scch" }).primaryKey(),
    seller_id: model.text(),
    before: model.json(),
    after: model.json(),
    // The seller user who changed it; created_at says when.
    changed_by: model.text(),
  })
  .indexes([{ on: ["seller_id", "created_at"] }])

export default SellerContactChange
