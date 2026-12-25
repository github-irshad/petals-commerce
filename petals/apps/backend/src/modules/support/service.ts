import { MedusaService } from "@medusajs/framework/utils"
import Ticket from "./models/ticket"
import TicketAttachment from "./models/ticket-attachment"
import TicketMessage from "./models/ticket-message"

class SupportModuleService extends MedusaService({ Ticket, TicketAttachment, TicketMessage }) {}

export default SupportModuleService
