import { model } from "@medusajs/framework/utils"

/**
 * One seller's performance numbers on one day (#129), written by the daily
 * job. `numbers` is { [metric]: { count, total } } (src/lib/seller-health),
 * so a rate can always be explained. One row per seller and India date.
 */
const SellerMetric = model
  .define("seller_metric", {
    id: model.id({ prefix: "smet" }).primaryKey(),
    seller_id: model.text(),
    day: model.text(),
    numbers: model.json(),
    computed_at: model.dateTime(),
  })
  .indexes([{ on: ["seller_id", "day"], unique: true, where: "deleted_at IS NULL" }, { on: ["day"] }])

export default SellerMetric
