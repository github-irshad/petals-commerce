import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import SbmDeliveryProviderService from "./service"

export default ModuleProvider(Modules.FULFILLMENT, { services: [SbmDeliveryProviderService] })
