import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { acknowledgeGrievance, safeErrorCode } from "../lib/notifications/support"
import { SUPPORT_TICKET_CREATED } from "../workflows/support-ticket"

/** Grievance acknowledgement email (#47), on the worker, right after the grievance is filed. */
export default async function supportTicketCreated({ event, container }: SubscriberArgs<{ id?: string; type?: string }>) {
  const d = event.data ?? {}
  if (d.type !== "grievance" || !d.id) return
  try {
    await acknowledgeGrievance(container, d.id)
  } catch (e) {
    // The ticket id and an error code only: messages can carry the shopper's email.
    container.resolve(ContainerRegistrationKeys.LOGGER).error(`support-ticket-created ${d.id}: failed (${safeErrorCode(e)})`)
  }
}

export const config: SubscriberConfig = { event: SUPPORT_TICKET_CREATED }
