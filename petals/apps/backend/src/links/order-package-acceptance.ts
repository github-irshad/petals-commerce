import OrderModule from "@medusajs/medusa/order"
import { defineLink } from "@medusajs/framework/utils"
import OrderCareModule from "../modules/order-care"

// Whether the seller accepted the order (#113), by the acceptance's order_id. Read-only: no link table.
// It lives in order_care, not package_tracking: Medusa keeps one read-only link per module,
// so a second one to package_tracking would hide `package_shipment`.
// Lets order queries read `package_acceptance.*` in the same query.
export default defineLink(
  { linkable: OrderModule.linkable.order, field: "id" },
  { ...OrderCareModule.linkable.packageAcceptance.id, primaryKey: "order_id" },
  { readOnly: true }
)
