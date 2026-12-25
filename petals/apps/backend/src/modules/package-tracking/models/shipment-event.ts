import { model } from "@medusajs/framework/utils"
import { PACKAGE_STATUSES, SHIPMENT_EVENTS } from "../../../lib/shipping/status"
import PackageShipment from "./package-shipment"

/**
 * The normalised delivery event log (#91, lifecycles §3), append-only.
 * Every provider's events are mapped to one list; the provider's own code
 * is kept in `raw_code` for support. `idempotency_key` (provider + AWB +
 * event + time) makes a repeated event a no-op.
 */
const ShipmentEvent = model
  .define("shipment_event", {
    id: model.id({ prefix: "shev" }).primaryKey(),
    order_id: model.text(),
    provider: model.text(),
    awb: model.text(),
    event: model.enum([...SHIPMENT_EVENTS]),
    raw_code: model.text(),
    status_before: model.enum([...PACKAGE_STATUSES]),
    status_after: model.enum([...PACKAGE_STATUSES]),
    ndr_reason: model.text().nullable(),
    note: model.text().nullable(),
    occurred_at: model.dateTime(),
    // Who recorded it: our team (admin user id), a provider webhook, or later the seller.
    actor_type: model.enum(["admin", "provider", "seller"]),
    actor_id: model.text().nullable(),
    idempotency_key: model.text(),
    package_shipment: model.belongsTo(() => PackageShipment, { mappedBy: "events" }),
  })
  .indexes([
    { on: ["idempotency_key"], unique: true, where: "deleted_at IS NULL" },
    { on: ["order_id", "occurred_at"] },
  ])

export default ShipmentEvent
