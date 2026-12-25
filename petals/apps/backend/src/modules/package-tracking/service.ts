import { MedusaService } from "@medusajs/framework/utils"
import PackageShipment from "./models/package-shipment"
import ShipmentEvent from "./models/shipment-event"

class PackageTrackingModuleService extends MedusaService({ PackageShipment, ShipmentEvent }) {}

export default PackageTrackingModuleService
