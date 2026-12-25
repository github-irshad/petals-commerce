import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"

/*
 * Shopper message channels (#92, ADR-003). One mechanism: Medusa's
 * notification module, with one provider per channel picked in
 * medusa-config (several can be active at once, e.g. a WhatsApp provider
 * and a different SMS provider). Today the only provider for "whatsapp"
 * and "sms" is the local one, which only logs and runs outside production
 * (the owner picks a vendor later, 25 Dec 2026); in production an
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

export type ChannelMessage = {
  /** E.164, e.g. +919847012345 */
  to: string
  template: string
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

type NotificationService = {
  createNotifications(d: unknown): Promise<unknown>
  listNotifications(f: unknown, c?: unknown): Promise<{ id: string }[]>
  updateNotifications(d: { id: string; data: object }): Promise<unknown>
}

/**
 * Overwrites the stored text of what was sent (Medusa keeps a notification
 * row with its data) with `masked`: for texts that must never be kept, such
 * as sign-in codes. By id, or by idempotency key when the send failed or
 * timed out after the row was written. Never throws.
 */
export async function maskSent(container: MedusaContainer, ref: { id?: string | null; idempotency_key: string }, masked: string) {
  const svc = container.resolve(Modules.NOTIFICATION) as unknown as NotificationService
  try {
    const ids = ref.id ? [ref.id] : (await svc.listNotifications({ idempotency_key: ref.idempotency_key }, { select: ["id"] })).map((n) => n.id)
    for (const id of ids) await svc.updateNotifications({ id, data: { text: masked, provider_template: null } })
    return ids.length
  } catch {
    return 0
  }
}

/** Sends on one channel, or throws. Returns the stored notification's id and its idempotency key. */
export async function sendOnChannel(container: MedusaContainer, channel: MessageChannel, m: ChannelMessage): Promise<{ id: string | null; idempotency_key: string }> {
  const idempotency_key = `${m.key}:${channel}`
  const sent = await withTimeout(
    container.resolve(Modules.NOTIFICATION).createNotifications({
      to: m.to,
      channel,
      template: m.template,
      data: { text: m.text, provider_template: m.provider_template },
      receiver_id: m.receiver_id ?? undefined,
      resource_id: m.resource_id ?? undefined,
      resource_type: m.resource_type ?? undefined,
      trigger_type: m.template,
      idempotency_key,
    }),
    timeoutMs()
  )
  const row = (Array.isArray(sent) ? sent[0] : sent) as { id?: string } | undefined
  return { id: row?.id ?? null, idempotency_key }
}

/** The preferred channel, then the other one if the first fails or isn't set up. */
export async function sendWithFallback(
  container: MedusaContainer,
  preferred: MessageChannel,
  m: Omit<ChannelMessage, "provider_template">,
  templateRefs: Partial<Record<MessageChannel, string>> = {},
  { maskAs }: { maskAs?: string } = {}
): Promise<SendOutcome> {
  const order: MessageChannel[] = preferred === "sms" ? ["sms", "whatsapp"] : ["whatsapp", "sms"]
  const codes: string[] = []
  for (const [i, channel] of order.entries()) {
    try {
      const r = await sendOnChannel(container, channel, { ...m, provider_template: templateRefs[channel] ?? null })
      if (maskAs) await maskSent(container, r, maskAs)
      return { sent: true, channel, fell_back: i > 0 }
    } catch (e) {
      // A failed or timed-out send may still have left a row with the text.
      if (maskAs) await maskSent(container, { idempotency_key: `${m.key}:${channel}` }, maskAs)
      codes.push(`${channel}:${failureCode(e)}`)
    }
  }
  return { sent: false, code: codes.join(",").slice(0, 120), tried: order }
}

/**
 * The channels a real vendor's provider serves, from MESSAGE_VENDOR_CHANNELS
 * ("whatsapp,sms"); set it when a vendor's provider is added to
 * medusa-config. Outside development and tests, texts that must not land in
 * a log (sign-in codes) are refused on any other channel.
 */
export function vendorChannels(): MessageChannel[] {
  return String(process.env.MESSAGE_VENDOR_CHANNELS ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter((c): c is MessageChannel => (MESSAGE_CHANNELS as readonly string[]).includes(c))
}
