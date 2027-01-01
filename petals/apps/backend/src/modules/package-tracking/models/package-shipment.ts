import { model } from "@medusajs/framework/utils"
import { PACKAGE_STATUSES } from "../../../lib/shipping/status"
import ShipmentEvent from "./shipment-event"

/**
 * One package's shipment (#91; lifecycles §0, §2): one row per seller order,
 * written when its courier is booked (`ready_to_ship`) or when it ships. `package_status` is the marketplace step Medusa
 * doesn't have (out for delivery, failed attempt, RTO, lost); Medusa's own
 * fulfilment, shipment and delivery are kept in step for money and stock.
 * Moves only through the shipment workflow, which checks the allowed moves.
 */
const PackageShipment = model
  .define("package_shipment", {
    id: model.id({ prefix: "pship" }).primaryKey(),
    order_id: model.text(),
    seller_id: model.text().nullable(),
    // Which shipping provider handles it (ADR-003); "manual" = our team.
    provider: model.text(),
    courier_name: model.text(),
    awb: model.text(),
    tracking_url: model.text().nullable(),
    package_status: model.enum([...PACKAGE_STATUSES]),
    // The Medusa fulfilment kept in step.
    fulfillment_id: model.text().nullable(),
    shipped_at: model.dateTime().nullable(),
    out_for_delivery_at: model.dateTime().nullable(),
    delivered_at: model.dateTime().nullable(),
    failed_at: model.dateTime().nullable(),
    rto_at: model.dateTime().nullable(),
    rto_delivered_at: model.dateTime().nullable(),
    lost_at: model.dateTime().nullable(),
    // Failed delivery attempts so far, and the latest reason (NDR).
    attempts: model.number().default(0),
    ndr_reason: model.text().nullable(),
    last_event_at: model.dateTime().nullable(),
    // The booked courier was cancelled before pickup (EC-309): this AWB is void until it is booked or shipped again.
    booking_cancelled_at: model.dateTime().nullable(),
    // Why our team must look at it (EC-309, ATTENTION_REASONS); cleared by the next delivery event.
    attention: model.text().nullable(),
    events: model.hasMany(() => ShipmentEvent, { mappedBy: "package_shipment" }),
  })
  .cascades({ delete: ["events"] })
  .indexes([
    { on: ["order_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["seller_id"] },
    { on: ["package_status"] },
    { on: ["provider", "awb"] },
    { on: ["attention"], where: "attention IS NOT NULL AND deleted_at IS NULL" },
  ])

export default PackageShipment
