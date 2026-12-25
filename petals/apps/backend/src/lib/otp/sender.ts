import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"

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

const SENDERS: Record<string, OtpSender> = { dev: devSender }

export function otpSender(): OtpSender {
  const name = (process.env.OTP_PROVIDER || "dev").trim()
  const sender = SENDERS[name]
  if (!sender) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Sign-in codes can't be sent right now.")
  return sender
}
