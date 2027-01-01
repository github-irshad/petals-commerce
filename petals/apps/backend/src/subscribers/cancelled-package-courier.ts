import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { loadShipment } from "../lib/shipping/package-shipment"
import { shippingProvider } from "../lib/shipping/registry"
import { PACKAGE_TRACKING_MODULE } from "../modules/package-tracking"
import type PackageTrackingModuleService from "../modules/package-tracking/service"

/** A cancelled package whose courier is already booked (EC-309): the courier is called off, so nobody comes for it and it isn't charged. */
export default async function cancelledPackageCourier({ event, container }: SubscriberArgs<{ id?: string }>) {
  const orderId = event.data?.id
  if (!orderId) return
  const shipment = await loadShipment(container, orderId)
  if (!shipment || shipment.package_status !== "ready_to_ship" || shipment.booking_cancelled_at) return
  const { courier } = shippingProvider(shipment.provider)
  if (!courier) return
  try {
    await courier.cancel(shipment.awb)
    const svc = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
    await svc.updatePackageShipments({ id: shipment.id, booking_cancelled_at: new Date(), attention: null } as any)
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).error(`${orderId} is cancelled but its courier is still booked (${courier.name}, AWB ${shipment.awb}). Cancel it in the provider's dashboard. ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = { event: "order.canceled", context: { subscriberId: "cancelled-package-courier" } }
