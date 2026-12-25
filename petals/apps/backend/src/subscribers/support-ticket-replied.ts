import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { notifyTicketReply, safeErrorCode } from "../lib/notifications/support"
import { SUPPORT_TICKET_REPLIED } from "../workflows/support-thread"

/** "You have a reply" email (#186), on the worker, after our team replies on a ticket. */
export default async function supportTicketReplied({ event, container }: SubscriberArgs<{ ticket_id?: string; message_id?: string; author_type?: string }>) {
  const d = event.data ?? {}
  if (d.author_type !== "team" || !d.ticket_id || !d.message_id) return
  try {
    await notifyTicketReply(container, d.ticket_id, d.message_id)
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).error(`support-ticket-replied ${d.ticket_id}: failed (${safeErrorCode(e)})`)
  }
}

export const config: SubscriberConfig = { event: SUPPORT_TICKET_REPLIED }
