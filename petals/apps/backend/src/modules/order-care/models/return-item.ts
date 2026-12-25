import { model } from "@medusajs/framework/utils"
import ReturnRequest from "./return-request"

/** One returned line of a return request (#45): reason per item, refund value worked out from the line. */
const ReturnItem = model
  .define("package_return_item", {
    id: model.id({ prefix: "ritem" }).primaryKey(),
    line_item_id: model.text(),
    quantity: model.number(),
    reason: model.text(),
    note: model.text().nullable(),
    // What these units cost the shopper (line total share, tax included), rupees.
    amount: model.bigNumber(),
    return_request: model.belongsTo(() => ReturnRequest, { mappedBy: "items" }),
  })
  .indexes([{ on: ["line_item_id"] }])

export default ReturnItem
