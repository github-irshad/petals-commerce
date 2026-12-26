import { model } from "@medusajs/framework/utils"
import ReturnItem from "./return-item"

/**
 * A shopper's return of items from one delivered package (#45, lifecycles
 * §6). Status follows §6 (moves outside it are refused); Medusa's own return
 * (`medusa_return_id`) is created with it so Medusa's return events, stock
 * and emails work. Sellers answer `requested` returns by `reply_by` (#127);
 * our team moves the other steps in admin until couriers report pickups.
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
    // The seller's answer (#127): due by reply_by, else our team decides. A rejection is checked by our team; its note is shown to the shopper.
    reply_by: model.dateTime().nullable(),
    seller_decision: model.enum(["approved", "rejected"]).nullable(),
    seller_note: model.text().nullable(),
    seller_decided_at: model.dateTime().nullable(),
    // The shopper asked us once to look again at a rejection.
    appeal_note: model.text().nullable(),
    appealed_at: model.dateTime().nullable(),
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
    { on: ["seller_id", "status", "created_at"] },
  ])

export default ReturnRequest
