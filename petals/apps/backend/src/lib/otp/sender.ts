import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { randomUUID } from "node:crypto"
import { maskSent, sendOnChannel, sendWithFallback, vendorChannels } from "../messages/channels"

/*
 * How shopper sign-in codes are sent (board #33). Provider-neutral
 * (ADR-003): SMS needs DLT registration and WhatsApp a business account,
 * so each real sender is added as its own provider and picked with
 * OTP_PROVIDER. Today only "dev" exists: it emails the code to a local
 * inbox (Mailpit) and runs only when NODE_ENV is development or test.
 */
export interface OtpSender {
  readonly name: string
  send(container: MedusaContainer, phone: string, code: string): Promise<void>
}

const devSender: OtpSender = {
  name: "dev",
  async send(container, phone, code) {
    // Fail closed: only on a developer's machine or in tests.
    if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Sign-in codes can't be sent yet.")
    }
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: process.env.OTP_DEV_INBOX || "otp@localhost.test",
      channel: "email",
      template: "shopper-otp-dev",
      data: { phone, code },
      trigger_type: "shopper-otp",
    })
  },
}

/*
 * The real senders use the shopper message channels (#92, lib/messages):
 * one mechanism for codes and order updates, with the vendor's provider
 * registered per channel in medusa-config once there is an account.
 * OTP_PROVIDER=whatsapp tries WhatsApp, then SMS; =sms sends SMS only.
 *
 * The code is never kept: the idempotency key holds neither the number nor
 * the code (a random id), and the stored notification's text is masked
 * straight after the send, whether it worked, failed or timed out. Outside
 * development and tests a channel without a real vendor's provider
 * (MESSAGE_VENDOR_CHANNELS) is refused, so a code is never "sent" into a log.
 */
const MASKED = "[sign-in code hidden]"
const channelSender = (first: "whatsapp" | "sms"): OtpSender => ({
  name: first,
  async send(container, phone, code) {
    const allowed = first === "sms" ? (["sms"] as const) : (["whatsapp", "sms"] as const)
    const dev = process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test"
    if (!dev && !allowed.some((c) => vendorChannels().includes(c))) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Sign-in codes can't be sent: no SMS or WhatsApp provider is set up.")
    }
    const text = `${code} is your Selected by Mike sign-in code. It works for 10 minutes. Don't share it with anyone.`
    const m = { to: phone, template: "shopper-otp", text, key: `otp:${randomUUID()}` }
    if (first === "sms") {
      try {
        const r = await sendOnChannel(container, "sms", { ...m, provider_template: null })
        await maskSent(container, r, MASKED)
        return
      } catch {
        await maskSent(container, { idempotency_key: `${m.key}:sms` }, MASKED)
        throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Sign-in codes can't be sent right now.")
      }
    }
    const r = await sendWithFallback(container, "whatsapp", m, {}, { maskAs: MASKED })
    if (!r.sent) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Sign-in codes can't be sent right now.")
  },
})

const SENDERS: Record<string, OtpSender> = { dev: devSender, whatsapp: channelSender("whatsapp"), sms: channelSender("sms") }

export function otpSender(): OtpSender {
  const name = (process.env.OTP_PROVIDER || "dev").trim()
  const sender = SENDERS[name]
  if (!sender) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Sign-in codes can't be sent right now.")
  return sender
}
