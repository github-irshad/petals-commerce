import { model } from "@medusajs/framework/utils"

/**
 * A weekly-picks newsletter sign-up (board #94). Double opt-in: "pending"
 * until the shopper clicks the link we email, then "confirmed". Tokens are
 * stored only as SHA-256 hashes. No sale or daily emails go to this list.
 */
const NewsletterSubscriber = model
  .define("newsletter_subscriber", {
    id: model.id({ prefix: "nsub" }).primaryKey(),
    // Lowercased
    email: model.text(),
    sales_channel_id: model.text(),
    status: model.enum(["pending", "confirmed", "unsubscribed"]).default("pending"),
    confirm_token_hash: model.text().nullable(),
    confirm_expires_at: model.dateTime().nullable(),
    // Stable per subscriber, for the unsubscribe link in every email
    unsubscribe_token_hash: model.text(),
    confirmed_at: model.dateTime().nullable(),
    unsubscribed_at: model.dateTime().nullable(),
    // Last time a confirmation email was sent, to limit resends
    last_sent_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["email", "sales_channel_id"], unique: true },
    { on: ["confirm_token_hash"] },
    { on: ["unsubscribe_token_hash"] },
    { on: ["status"] },
  ])

export default NewsletterSubscriber
