import { model } from "@medusajs/framework/utils"

/**
 * One-time sign-in code for a mobile number (board #33). One row per
 * number. Codes and sign-up tickets are stored only as hashes. Three wrong
 * codes lock the number for 15 minutes.
 */
const PhoneOtp = model
  .define("phone_otp", {
    id: model.id({ prefix: "potp" }).primaryKey(),
    // E.164, e.g. +919847012345
    phone: model.text(),
    code_hash: model.text().nullable(),
    expires_at: model.dateTime().nullable(),
    attempts: model.number().default(0),
    locked_until: model.dateTime().nullable(),
    last_sent_at: model.dateTime().nullable(),
    // Sends in the current hour window, to cap SMS cost and abuse
    sends_in_window: model.number().default(0),
    window_started_at: model.dateTime().nullable(),
    // After a correct code for a new number: lets the shopper finish sign-up
    signup_ticket_hash: model.text().nullable(),
    signup_ticket_expires_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["phone"], unique: true }])

export default PhoneOtp
