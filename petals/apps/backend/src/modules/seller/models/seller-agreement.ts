import { model } from "@medusajs/framework/utils"
import Seller from "./seller"

/**
 * A seller's acceptance of one version of the seller agreement (board #103):
 * who accepted, when, from where, and the hash of the exact text. Rows are
 * never edited; accepting a new version adds a row.
 */
const SellerAgreement = model
  .define("seller_agreement", {
    id: model.id({ prefix: "sagr" }).primaryKey(),
    version: model.text(),
    policy_version_id: model.text(),
    content_hash: model.text(),
    signed_at: model.dateTime(),
    // seller_user id, and the name they typed as their signature
    signed_by: model.text(),
    signed_name: model.text(),
    ip: model.text().nullable(),
    user_agent: model.text().nullable(),
    // For a future e-sign provider (Aadhaar eSign etc.)
    esign_reference: model.text().nullable(),
    seller: model.belongsTo(() => Seller, { mappedBy: "agreements" }),
  })
  .indexes([
    { on: ["seller_id", "signed_at"] },
    // One signature per version, enforced by the database (double clicks, races)
    { on: ["seller_id", "version"], unique: true, where: "deleted_at IS NULL" },
  ])

export default SellerAgreement
