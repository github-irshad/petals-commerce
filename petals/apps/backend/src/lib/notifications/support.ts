import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { SUPPORT_MODULE } from "../../modules/support"
import type SupportModuleService from "../../modules/support/service"
import { getBrandConfigForSalesChannels } from "../brand-config"
import { ticketReference } from "../support"

/*
 * Grievance acknowledgement (#47, Consumer Protection (E-Commerce) Rules
 * 2020: acknowledge within 48 hours). Sent on the worker as soon as the
 * grievance is filed, to the email given on the form, and only about that
 * grievance:
 * - nothing the sender typed is repeated (not the name, not the complaint),
 *   so the form can't be used to send someone else a message of our choosing;
 * - once per grievance (idempotency key), and the form is rate-limited per
 *   visitor and per email address;
 * - the email itself is the acknowledgement: the ticket is marked
 *   acknowledged. If it fails, the ticket stays "new" and shows as due in
 *   admin, which must acknowledge it by hand within 48 hours.
 */
/**
 * What can be logged about a failure without personal data: the error's
 * code (e.g. SMTP "EENVELOPE", response code 550) or its class name, never
 * its message, which can carry an email address.
 */
export function safeErrorCode(e: unknown): string {
  const err = (e ?? {}) as { code?: unknown; responseCode?: unknown; name?: unknown }
  const parts = [err.code, err.responseCode].filter((v) => typeof v === "string" || typeof v === "number").map((v) => String(v).replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 40))
  if (parts.length) return parts.join(" ")
  return typeof err.name === "string" ? err.name.replace(/[^A-Za-z0-9_]/g, "").slice(0, 40) || "Error" : "Error"
}

/**
 * "You have a reply" (#186), after our team replies on a ticket. Only to
 * the account's CONFIRMED email (customer.email, set by email verification;
 * never the address typed on a form), and never the reply itself, which
 * can hold personal details: just the reference and a link to sign in and
 * read it. Once per reply (idempotency key). No confirmed email: nothing
 * is sent (SMS and WhatsApp come with #92).
 */
export async function notifyTicketReply(container: MedusaContainer, ticketId: string, messageId: string) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
  const [t] = await support.listTickets({ id: ticketId }, { take: 1 })
  if (!t?.customer_id) return { sent: false as const, reason: "no_account" as const }
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "customer", fields: ["id", "email", "has_account"], filters: { id: t.customer_id } })
  const c = data[0] as { email?: string | null; has_account?: boolean } | undefined
  const email = c?.has_account === true && typeof c.email === "string" && c.email.includes("@") ? c.email : null
  if (!email) return { sent: false as const, reason: "no_confirmed_email" as const }
  try {
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: email,
      channel: "email",
      template: "shopper-ticket-reply",
      data: { reference: ticketReference(t.type as "grievance" | "problem", t.display_id), ticket_id: t.id },
      resource_id: t.id,
      resource_type: "support_ticket",
      receiver_id: t.customer_id,
      trigger_type: "shopper-ticket-reply",
      idempotency_key: `ticket-reply:${messageId}`,
    })
    return { sent: true as const }
  } catch (e) {
    logger.warn(`Ticket reply email for ${t.id} failed (${safeErrorCode(e)})`)
    return { sent: false as const, reason: "failed" as const }
  }
}

export async function acknowledgeGrievance(container: MedusaContainer, ticketId: string) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
  const [t] = await support.listTickets({ id: ticketId, type: "grievance" }, { take: 1 })
  if (!t) return { sent: false as const, reason: "not_found" as const }
  if (t.ack_sent_at) return { sent: false as const, reason: "already_sent" as const }
  if (!t.contact_email) return { sent: false as const, reason: "no_email" as const }

  const brand = await getBrandConfigForSalesChannels(container, [t.sales_channel_id], ["name", "grievance_officer", "support_email"])
  const officer = (brand?.grievance_officer ?? null) as { name?: string; email?: string } | null
  const reference = ticketReference("grievance", t.display_id)
  try {
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: t.contact_email,
      channel: "email",
      template: "shopper-grievance-received",
      data: {
        reference,
        filed_at: new Date(t.created_at).toISOString(),
        resolve_by: new Date(t.resolve_by).toISOString(),
        brand_name: brand?.name ?? "Selected by Mike",
        officer_name: officer?.name ?? null,
        officer_email: officer?.email ?? null,
      },
      resource_id: t.id,
      resource_type: "support_ticket",
      receiver_id: t.customer_id ?? undefined,
      trigger_type: "shopper-grievance-received",
      idempotency_key: `grievance-ack:${t.id}`,
    })
  } catch (e) {
    // Never the provider's message: it can contain the recipient's email (PII). The ticket id is enough to find it.
    logger.warn(`Grievance acknowledgement for ${t.id} failed (${safeErrorCode(e)})`)
    return { sent: false as const, reason: "failed" as const }
  }
  const now = new Date()
  await support.updateTickets({ id: t.id, ack_sent_at: now, ...(t.status === "new" ? { status: "acknowledged", acknowledged_at: now } : {}) } as never)
  return { sent: true as const }
}
