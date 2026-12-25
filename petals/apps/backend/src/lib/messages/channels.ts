import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"

/*
 * Shopper message channels (#92, ADR-003). One mechanism: Medusa's
 * notification module, with one provider per channel picked in
 * medusa-config (several can be active at once, e.g. a WhatsApp provider
 * and a different SMS provider). Today the only provider for "whatsapp"
 * and "sms" is the dev sender (src/modules/notification-dev-messages),
 * development and tests only, which logs just the template and last 4
 * digits (the owner picks a vendor later, 25 Dec 2026); anywhere else an
 * unconfigured channel is "not set up" and nothing is sent.
 *
 * - WhatsApp first, SMS as the fallback when WhatsApp fails or isn't set up
 *   (or SMS first if the shopper chose it, with WhatsApp as the fallback).
 * - Every send has a timeout.
 * - Templates are ids ("order-shipped"); the vendor's own ids (DLT template
 *   id for SMS, WhatsApp template name) come from the brand's
 *   notification_templates config: { "order-shipped": { "sms": "...", "whatsapp": "..." } }.
 */

export const MESSAGE_CHANNELS = ["whatsapp", "sms"] as const
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number]

const timeoutMs = () => Math.max(1000, Number(process.env.MESSAGE_SEND_TIMEOUT_MS) || 10_000)

/**
 * One message on a channel. `text` is stored by Medusa in the notification
 * row (data.text) and is kept, so it must never hold a secret: sign-in codes
 * do NOT go through these channels. When a vendor is added, the real OTP
 * sender must hand the code to the provider through a path that is never
 * persisted (never notification.data, never a log line).
 */
export type ChannelMessage = {
  /** E.164, e.g. +919847012345 */
  to: string
  template: string
  /** Stored and shown in the notification log: no secrets (see above) */
  text: string
  /** The vendor's own template id for this channel, from config (null until filled in) */
  provider_template: string | null
  /** Unique per event and record; the channel is added */
  key: string
  receiver_id?: string | null
  resource_id?: string | null
  resource_type?: string | null
}

export type SendOutcome =
  | { sent: true; channel: MessageChannel; fell_back: boolean }
  | { sent: false; code: string; tried: MessageChannel[] }

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout
  return Promise.race([
    p.finally(() => clearTimeout(timer)),
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "timeout" })), ms)
    }),
  ])
}

/** A short, safe code for why a send failed: never the provider's message (it can hold the number). */
export function failureCode(e: unknown): string {
  const err = (e ?? {}) as { code?: unknown; type?: unknown; message?: unknown }
  if (err.code === "timeout") return "timeout"
  if (err.type === MedusaError.Types.NOT_FOUND || /Could not find a notification provider/i.test(String(err.message ?? ""))) return "not_configured"
  if (typeof err.code === "string" || typeof err.code === "number") return String(err.code).replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 40) || "error"
  return "error"
}

/** Sends on one channel, or throws. */
export async function sendOnChannel(container: MedusaContainer, channel: MessageChannel, m: ChannelMessage) {
  await withTimeout(
    container.resolve(Modules.NOTIFICATION).createNotifications({
      to: m.to,
      channel,
      template: m.template,
      data: { text: m.text, provider_template: m.provider_template },
      receiver_id: m.receiver_id ?? undefined,
      resource_id: m.resource_id ?? undefined,
      resource_type: m.resource_type ?? undefined,
      trigger_type: m.template,
      idempotency_key: `${m.key}:${channel}`,
    }),
    timeoutMs()
  )
}

/** The preferred channel, then the other one if the first fails or isn't set up. */
export async function sendWithFallback(
  container: MedusaContainer,
  preferred: MessageChannel,
  m: Omit<ChannelMessage, "provider_template">,
  templateRefs: Partial<Record<MessageChannel, string>> = {}
): Promise<SendOutcome> {
  const order: MessageChannel[] = preferred === "sms" ? ["sms", "whatsapp"] : ["whatsapp", "sms"]
  const codes: string[] = []
  for (const [i, channel] of order.entries()) {
    try {
      await sendOnChannel(container, channel, { ...m, provider_template: templateRefs[channel] ?? null })
      return { sent: true, channel, fell_back: i > 0 }
    } catch (e) {
      codes.push(`${channel}:${failureCode(e)}`)
    }
  }
  return { sent: false, code: codes.join(",").slice(0, 120), tried: order }
}
