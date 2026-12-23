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
    // No email address in the log (PII); the ticket id is enough to find it.
    logger.warn(`Grievance acknowledgement for ${t.id} failed: ${(e as Error).message}`)
    return { sent: false as const, reason: "failed" as const }
  }
  const now = new Date()
  await support.updateTickets({ id: t.id, ack_sent_at: now, ...(t.status === "new" ? { status: "acknowledged", acknowledged_at: now } : {}) } as never)
  return { sent: true as const }
}
