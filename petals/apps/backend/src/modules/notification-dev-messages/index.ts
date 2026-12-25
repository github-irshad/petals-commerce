import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import DevMessagesNotificationService from "./service"

export default ModuleProvider(Modules.NOTIFICATION, {
  services: [DevMessagesNotificationService],
})
