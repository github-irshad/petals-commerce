import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { loadPackage } from "../order-care/package"
import { parcelToBook } from "./booking"
import { loadShipment, trackedStatusOf } from "./package-shipment"
import { BookingError, type CourierOption } from "./provider"
import { bookingProviders } from "./registry"

export type OfferedCourier = CourierOption & { provider: string }

/**
 * The couriers a seller can choose from for their packed box (EC-309),
 * cheapest first, from every booking provider set up on this server. One
 * provider not answering doesn't hide the others'. Nothing is booked.
 */
export async function couriersForPackage(container: MedusaContainer, orderId: string): Promise<OfferedCourier[]> {
  const [pkg, shipment] = await Promise.all([loadPackage(container, orderId), loadShipment(container, orderId)])
  if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found.")
  if (shipment && !shipment.booking_cancelled_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A courier is already booked for this box.")
  const providers = bookingProviders()
  if (!providers.length) return []
  const parcel = await parcelToBook(container, pkg, trackedStatusOf(pkg, shipment))
  const answers = await Promise.allSettled(providers.map(async (p) => (await p.courier.options(parcel)).map((c) => ({ provider: p.id, ...c }))))
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const failed = answers.filter((a): a is PromiseRejectedResult => a.status === "rejected")
  for (const f of failed) logger.error(`Couriers for ${orderId}: ${(f.reason as Error).message}`)
  if (failed.length === answers.length) throw new BookingError("No provider answered.", "We couldn't get the couriers and prices just now. Try again in a minute.").toSeller()
  return answers.flatMap((a) => (a.status === "fulfilled" ? a.value : [])).sort((x, y) => x.price - y.price)
}
