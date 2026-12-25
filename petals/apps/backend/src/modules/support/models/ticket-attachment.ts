import { model } from "@medusajs/framework/utils"
import Ticket from "./ticket"

/**
 * A photo or screenshot on a ticket (#185). Re-encoded, encrypted and kept
 * in private storage under a generated key (it may show an address or a
 * face); only admins can download it. The uploaded file name is never kept.
 */
const TicketAttachment = model.define("support_ticket_attachment", {
  id: model.id({ prefix: "tkat" }).primaryKey(),
  ticket: model.belongsTo(() => Ticket, { mappedBy: "attachments" }),
  // The reply it came with (#186); null for photos sent with the ticket itself
  message_id: model.text().nullable(),
  file_key: model.text(),
  mime_type: model.text(),
  size_bytes: model.number(),
  sha256: model.text(),
})

export default TicketAttachment
