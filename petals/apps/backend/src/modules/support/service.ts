import { MedusaService } from "@medusajs/framework/utils"
import Ticket from "./models/ticket"
import TicketAttachment from "./models/ticket-attachment"

class SupportModuleService extends MedusaService({ Ticket, TicketAttachment }) {}

export default SupportModuleService
