import { model } from "@medusajs/framework/utils"

/**
 * One SMS / WhatsApp message to a shopper (#92), for support and for
 * "once per event". Never the text and never the full number: the
 * template id, the channel it went on (and whether it fell back from
 * WhatsApp), the last 4 digits and what happened.
 */
const MessageLog = model
  .define("message_log", {
    id: model.id({ prefix: "mlog" }).primaryKey(),
    customer_id: model.text(),
    // Event + record, e.g. "order-shipped:psh_123"; unique, so a redelivered event sends nothing new
    event_key: model.text(),
    template: model.text(),
    channel: model.enum(["whatsapp", "sms"]).nullable(),
    fell_back: model.boolean().default(false),
    to_last4: model.text().nullable(),
    status: model.enum(["sending", "sent", "failed", "skipped"]).default("sending"),
    // A code, never a provider message (which can hold the number)
    failure_code: model.text().nullable(),
    resource_type: model.text().nullable(),
    resource_id: model.text().nullable(),
    sent_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["event_key"], unique: true, where: "deleted_at IS NULL" },
    { on: ["customer_id", "created_at"] },
  ])

export default MessageLog
