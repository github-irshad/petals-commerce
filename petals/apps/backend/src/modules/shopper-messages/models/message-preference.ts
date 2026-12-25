import { model } from "@medusajs/framework/utils"

/**
 * A shopper's message choices (#92). Order updates can't be turned off;
 * the shopper only picks WhatsApp (SMS as the fallback) or SMS. Marketing
 * is opt-in, off by default, with the time consent was given or withdrawn
 * (proof of consent, DPDP). Written only through our own validated route.
 */
const MessagePreference = model
  .define("message_preference", {
    id: model.id({ prefix: "mpref" }).primaryKey(),
    customer_id: model.text(),
    order_updates_channel: model.enum(["whatsapp", "sms"]).default("whatsapp"),
    // Mike's picks, weekly (email); not sent by #92
    picks_opt_in: model.boolean().default(false),
    picks_consent_at: model.dateTime().nullable(),
    picks_withdrawn_at: model.dateTime().nullable(),
    // Sales and offers; not sent by #92
    offers_opt_in: model.boolean().default(false),
    offers_consent_at: model.dateTime().nullable(),
    offers_withdrawn_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["customer_id"], unique: true, where: "deleted_at IS NULL" }])

export default MessagePreference
