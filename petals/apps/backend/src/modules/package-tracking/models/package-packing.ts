import { model } from "@medusajs/framework/utils"

/**
 * How the seller packed one package (#115; lifecycles §2 `ready_to_ship`):
 * the closed box's size and weight and who ships it. One row per seller
 * order, written under the bag's lock; it can be corrected until it ships.
 */
const PackagePacking = model
  .define("package_packing", {
    id: model.id({ prefix: "ppack" }).primaryKey(),
    order_id: model.text(),
    seller_id: model.text(),
    // platform: a courier we book picks it up. self_ship: the seller's own courier.
    method: model.enum(["platform", "self_ship"]),
    weight_g: model.number(),
    length_cm: model.number(),
    width_cm: model.number(),
    height_cm: model.number(),
    // The higher of the actual and the volumetric weight, by the brand's divisor when it was packed.
    chargeable_g: model.number(),
    packed_at: model.dateTime(),
    // The seller user who packed it.
    packed_by: model.text(),
  })
  .indexes([
    { on: ["order_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["seller_id"] },
  ])

export default PackagePacking
