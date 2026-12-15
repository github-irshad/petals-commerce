import crypto from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { NEWSLETTER_MODULE } from "../modules/newsletter"
import type NewsletterModuleService from "../modules/newsletter/service"

/*
 * Weekly picks newsletter (board #94), double opt-in: sign-up stores the
 * email as "pending" and sends a link; only the link confirms it. Every
 * reply is the same whether the email is new or known, so the form can't
 * be used to find out who has signed up.
 */

export const NewsletterSignup = z.object({ email: z.email().max(254) }).strict()
export const NewsletterToken = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{32,64}$/) }).strict()

const CONFIRM_TTL_MS = 48 * 60 * 60 * 1000
// One confirmation email per address every 10 minutes
const RESEND_GAP_MS = 10 * 60 * 1000

const newToken = () => crypto.randomBytes(32).toString("base64url")
const hash = (t: string) => crypto.createHash("sha256").update(t).digest("hex")

export async function signUp(container: MedusaContainer, emailRaw: string, salesChannelId: string): Promise<void> {
  const svc: NewsletterModuleService = container.resolve(NEWSLETTER_MODULE)
  const email = emailRaw.trim().toLowerCase()
  const [existing] = await svc.listNewsletterSubscribers({ email, sales_channel_id: salesChannelId }, { take: 1 })
  if (existing?.status === "confirmed") return
  if (existing?.last_sent_at && Date.now() - new Date(existing.last_sent_at).getTime() < RESEND_GAP_MS) return

  const confirm = newToken()
  const unsubscribe = newToken()
  const fields = {
    status: "pending" as const,
    confirm_token_hash: hash(confirm),
    confirm_expires_at: new Date(Date.now() + CONFIRM_TTL_MS),
    last_sent_at: new Date(),
  }
  let row
  try {
    row = existing
      ? await svc.updateNewsletterSubscribers({ id: existing.id, ...fields, unsubscribe_token_hash: hash(unsubscribe), unsubscribed_at: null })
      : await svc.createNewsletterSubscribers({ email, sales_channel_id: salesChannelId, ...fields, unsubscribe_token_hash: hash(unsubscribe) })
  } catch (e) {
    // Two sign-ups for the same address at once: the unique index keeps one row,
    // and that request already sent the email. Same answer either way.
    if (!existing && /unique|duplicate|already exists/i.test(String((e as Error)?.message))) return
    throw e
  }

  const notifications = container.resolve(Modules.NOTIFICATION)
  const sent = await notifications.createNotifications({
    to: email,
    channel: "email",
    template: "newsletter-confirm",
    data: { confirm_token: confirm, unsubscribe_token: unsubscribe },
    resource_id: row.id,
    resource_type: "newsletter_subscriber",
    trigger_type: "newsletter-confirm",
    idempotency_key: `newsletter-confirm:${row.id}:${fields.confirm_token_hash.slice(0, 16)}`,
  })
  // Don't keep working links in the notification log.
  const id = (Array.isArray(sent) ? sent[0] : sent)?.id
  if (id) {
    const service = notifications as unknown as { updateNotifications(d: { id: string; data: object }): Promise<unknown> }
    await service.updateNotifications({ id, data: { confirm_token: "••••", unsubscribe_token: "••••" } }).catch(() => {
      container.resolve(ContainerRegistrationKeys.LOGGER).warn("newsletter: could not blank the links in the notification log")
    })
  }
}

export async function confirm(container: MedusaContainer, token: string): Promise<boolean> {
  const svc: NewsletterModuleService = container.resolve(NEWSLETTER_MODULE)
  const [row] = await svc.listNewsletterSubscribers({ confirm_token_hash: hash(token) }, { take: 1 })
  if (!row || row.status !== "pending" || !row.confirm_expires_at || new Date(row.confirm_expires_at).getTime() < Date.now()) return false
  await svc.updateNewsletterSubscribers({ id: row.id, status: "confirmed", confirmed_at: new Date(), confirm_token_hash: null, confirm_expires_at: null })
  return true
}

export async function unsubscribe(container: MedusaContainer, token: string): Promise<boolean> {
  const svc: NewsletterModuleService = container.resolve(NEWSLETTER_MODULE)
  const [row] = await svc.listNewsletterSubscribers({ unsubscribe_token_hash: hash(token) }, { take: 1 })
  if (!row) return false
  if (row.status !== "unsubscribed") {
    await svc.updateNewsletterSubscribers({ id: row.id, status: "unsubscribed", unsubscribed_at: new Date(), confirm_token_hash: null, confirm_expires_at: null })
  }
  return true
}
