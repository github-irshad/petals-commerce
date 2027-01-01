import { MedusaError } from "@medusajs/framework/utils"
import { manualShippingProvider, selfShipProvider, type ShippingProvider } from "./provider"
import { shiprocketProvider } from "./shiprocket/provider"

/** Every shipping provider we know; a booking provider is offered only where it is set up. */
const PROVIDERS: ShippingProvider[] = [manualShippingProvider, selfShipProvider, shiprocketProvider]

export function shippingProvider(id: string): ShippingProvider {
  const p = PROVIDERS.find((x) => x.id === id)
  if (!p) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Unknown shipping provider ${id}.`)
  return p
}

/** Providers a courier can be booked with on this server; several can be at once (ADR-003). */
export const bookingProviders = () => PROVIDERS.flatMap((p) => (p.courier?.ready() ? [{ id: p.id, courier: p.courier }] : []))
