import { model } from "@medusajs/framework/utils"
import Ticket from "./ticket"

/**
 * One message in a ticket's thread (#186): from the shopper or from our
 * team. The ticket's own description is the first message and is not
 * repeated here. Plain text, always shown as text. Photos on a shopper's
 * reply are `support_ticket_attachment` rows with this message's id.
 */
const TicketMessage = model
  .define("support_ticket_message", {
    id: model.id({ prefix: "tmsg" }).primaryKey(),
    ticket: model.belongsTo(() => Ticket, { mappedBy: "messages" }),
    author_type: model.enum(["shopper", "team"]),
    // customer id (shopper) or admin user id (team)
    author_id: model.text().nullable(),
    body: model.text(),
  })
  .indexes([{ on: ["ticket_id", "created_at"] }])

export default TicketMessage
