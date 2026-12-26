import { model } from "@medusajs/framework/utils"

/**
 * The seller accepted a package (#113; lifecycles §2 `accepted`): one row
 * per seller order, written once under the bag's lock. No row means the
 * order is still waiting (`order_terms.accept_by` says until when).
 */
const PackageAcceptance = model
  .define("package_acceptance", {
    id: model.id({ prefix: "pacc" }).primaryKey(),
    order_id: model.text(),
    seller_id: model.text(),
    accepted_at: model.dateTime(),
    // The seller user who accepted it.
    accepted_by: model.text(),
  })
  .indexes([
    { on: ["order_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["seller_id"] },
  ])

export default PackageAcceptance
