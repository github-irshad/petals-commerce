import { MedusaService } from "@medusajs/framework/utils"
import MessageLog from "./models/message-log"
import MessagePreference from "./models/message-preference"

class ShopperMessagesModuleService extends MedusaService({ MessagePreference, MessageLog }) {}

export default ShopperMessagesModuleService
