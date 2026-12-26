import { MedusaService } from "@medusajs/framework/utils"
import PackagePacking from "./models/package-packing"
import PackageShipment from "./models/package-shipment"
import ShipmentEvent from "./models/shipment-event"

class PackageTrackingModuleService extends MedusaService({ PackagePacking, PackageShipment, ShipmentEvent }) {}

export default PackageTrackingModuleService
