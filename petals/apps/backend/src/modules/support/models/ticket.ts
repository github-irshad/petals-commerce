import { model } from "@medusajs/framework/utils"
import TicketAttachment from "./ticket-attachment"
import TicketMessage from "./ticket-message"

/**
 * One support ticket (Sprint 5): a grievance (#47, Consumer Protection
 * (E-Commerce) Rules 2020) or a reported problem (#185); replies and
 * escalation come with #93. The shopper sees `display_id` as a reference
 * (GRV-1001, T-1001), but it is sequential, so every shopper lookup also
 * checks `customer_id`. Guests can only file grievances and never look
 * tickets up.
 *
 * Due dates are fixed when the ticket is filed: acknowledge within 48 hours
 * (`acknowledge_by`), resolve within one month (`resolve_by`). Statuses and
 * moves: docs/lifecycles.md §12.
 */
const Ticket = model
  .define("support_ticket", {
    id: model.id({ prefix: "tkt" }).primaryKey(),
    display_id: model.autoincrement(),
    type: model.enum(["grievance", "problem"]),
    // waiting: our team replied and waits for the shopper; escalated: a problem passed to the grievance officer (#186)
    status: model.enum(["new", "acknowledged", "waiting", "resolved", "escalated"]).default("new"),
    // The brand's sales channel the ticket came through (its grievance officer and emails)
    sales_channel_id: model.text(),
    // Signed-in shopper; null for a guest grievance (or after account erasure)
    customer_id: model.text().nullable(),
    // Who to reply to, as given on the form
    contact_name: model.text().nullable(),
    contact_email: model.text().nullable(),
    contact_phone: model.text().nullable(),
    reply_via: model.enum(["sms", "whatsapp", "email"]).nullable(),
    // Problem topic (#185), e.g. "delivery"; null for a grievance
    topic: model.text().nullable(),
    // The shopper's own order (checkout order id), package (seller order) and item; ownership checked when filed
    order_id: model.text().nullable(),
    order_number: model.text().nullable(),
    package_order_id: model.text().nullable(),
    line_item_id: model.text().nullable(),
    description: model.text(),
    acknowledge_by: model.dateTime(),
    resolve_by: model.dateTime(),
    // When the automatic acknowledgement email went out
    ack_sent_at: model.dateTime().nullable(),
    acknowledged_at: model.dateTime().nullable(),
    resolved_at: model.dateTime().nullable(),
    resolution_note: model.text().nullable(),
    // Internal note, never shown to the shopper
    admin_note: model.text().nullable(),
    // Who marked it resolved: the team (with a note) or the shopper ("Mark as solved")
    resolved_by: model.enum(["team", "shopper"]).nullable(),
    reopened_count: model.number().default(0),
    // A problem escalated to the grievance officer points to its grievance; the grievance points back
    escalated_to_id: model.text().nullable(),
    escalated_from_id: model.text().nullable(),
    // The seller brought in when the issue is with the item (#93): which seller, when we asked,
    // and their answer as our team recorded it (Seller Centre's own screen comes later)
    seller_id: model.text().nullable(),
    seller_asked_at: model.dateTime().nullable(),
    seller_answer: model.text().nullable(),
    seller_answered_at: model.dateTime().nullable(),
    // Last message from either side, for the shopper's list
    last_message_at: model.dateTime().nullable(),
    attachments: model.hasMany(() => TicketAttachment, { mappedBy: "ticket" }),
    messages: model.hasMany(() => TicketMessage, { mappedBy: "ticket" }),
  })
  .cascades({ delete: ["attachments", "messages"] })
  .indexes([
    { on: ["type", "status", "created_at"] },
    { on: ["customer_id", "status"] },
    { on: ["contact_email"] },
    { on: ["sales_channel_id"] },
    { on: ["seller_id"] },
  ])

export default Ticket
