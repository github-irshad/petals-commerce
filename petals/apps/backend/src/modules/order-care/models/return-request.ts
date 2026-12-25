import { model } from "@medusajs/framework/utils"
import ReturnItem from "./return-item"

/**
 * A shopper's return of items from one delivered package (#45, lifecycles
 * §6). Status follows §6 (moves outside it are refused); Medusa's own return
 * (`medusa_return_id`) is created with it so Medusa's return events, stock
 * and emails work. Until sellers review returns (#127) and couriers report
 * pickups (#91), our team moves the steps in admin.
 *
 * The pickup address is a snapshot (the delivery address or a saved one).
 * COD orders are refunded to the shopper's UPI ID, stored encrypted
 * (ADR-005 style) with its last 4 characters for display. `risk_level` and
 * `risk_reasons` are the return-abuse score at the time of the request.
 */
const ReturnRequest = model
  .define("package_return", {
    id: model.id({ prefix: "rreq" }).primaryKey(),
    order_id: model.text(),
    order_group_id: model.text(),
    customer_id: model.text().nullable(),
    seller_id: model.text().nullable(),
    medusa_return_id: model.text().nullable(),
    status: model.enum(["requested", "approved", "team_review", "rejected", "pickup_scheduled", "picked_up", "received", "accepted", "claim_raised", "refunded", "cancelled", "closed"]),
    pickup_address: model.json().nullable(),
    refund_method: model.enum(["original", "upi"]),
    upi_encrypted: model.text().nullable(),
    upi_last4: model.text().nullable(),
    risk_level: model.enum(["low", "medium", "high"]),
    risk_reasons: model.json().nullable(),
    // Why it was rejected, closed or a claim raised (shown to the shopper for rejected).
    decision_note: model.text().nullable(),
    // Status moves: [{ status, at, by }], append-only.
    history: model.json().nullable(),
    items: model.hasMany(() => ReturnItem, { mappedBy: "return_request" }),
  })
  .cascades({ delete: ["items"] })
  .indexes([
    { on: ["order_id"] },
    { on: ["customer_id", "created_at"] },
    { on: ["status", "created_at"] },
    { on: ["risk_level"] },
  ])

export default ReturnRequest
