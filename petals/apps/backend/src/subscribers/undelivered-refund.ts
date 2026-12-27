import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { refundUndelivered, undeliveredShipment, UNDELIVERED_STATUSES } from "../lib/order-care/undelivered"
import { PACKAGE_SHIPMENT_EVENT } from "../workflows/record-shipment-event"

/**
 * A paid package that was lost, damaged on the way or came back to the
 * seller is refunded (#268), on the worker. A failure is logged; the
 * retry-package-refunds job tries again.
 */
type Data = { shipment_id?: string; status?: string; moved?: boolean }

export default async function undeliveredRefund({ event, container }: SubscriberArgs<Data>) {
  const d = event.data ?? {}
  if (!d.shipment_id || !d.moved || !UNDELIVERED_STATUSES.includes(d.status ?? "")) return
  try {
    const shipment = await undeliveredShipment(container, d.shipment_id)
    if (shipment) await refundUndelivered(container, shipment)
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`undelivered-refund ${d.shipment_id}: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = { event: PACKAGE_SHIPMENT_EVENT }
