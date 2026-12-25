import OrderModule from "@medusajs/medusa/order"
import { defineLink } from "@medusajs/framework/utils"
import PackageTrackingModule from "../modules/package-tracking"

// A seller order's shipment (#91), by the shipment's order_id. Read-only: no link table.
// Lets order queries read `package_shipment.*` (package status, courier, AWB) in the same query.
export default defineLink(
  { linkable: OrderModule.linkable.order, field: "id" },
  { ...PackageTrackingModule.linkable.packageShipment.id, primaryKey: "order_id" },
  { readOnly: true }
)
