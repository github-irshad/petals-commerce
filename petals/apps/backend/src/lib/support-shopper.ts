import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { SUPPORT_MODULE } from "../modules/support"
import type SupportModuleService from "../modules/support/service"
import { shopperTicketView } from "./support"
import { sellerNames } from "./support-admin"

/*
 * The shopper's own ticket (#186). Looked up by its id AND the signed-in
 * customer's id (references are sequential and never used for a lookup);
 * someone else's ticket is a 404, exactly like one that doesn't exist.
 */
export const TICKET_ID = /^tkt_[A-Za-z0-9]{1,60}$/

export async function myTicket(container: MedusaContainer, customerId: string | undefined, ticketId: string) {
  if (!customerId || !TICKET_ID.test(ticketId)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ticket not found.")
  const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
  const [t] = await support.listTickets({ id: ticketId, customer_id: customerId }, { relations: ["messages", "attachments"], take: 1 })
  if (!t) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ticket not found.")
  // The other end of an escalation is shown only if it is theirs too.
  const linkedId = t.escalated_to_id ?? t.escalated_from_id
  const [linked] = linkedId ? await support.listTickets({ id: linkedId, customer_id: customerId }, { select: ["id", "type", "display_id"], take: 1 }) : []
  const names = await sellerNames(container, [t.seller_id])
  return shopperTicketView(t as never, (linked as never) ?? null, new Date(), t.seller_id ? names.get(t.seller_id) ?? null : null)
}
