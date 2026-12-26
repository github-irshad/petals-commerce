import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { SHIPMENT_EVENTS, type ShipmentEventCode } from "./status"

/*
 * Shipping providers (#91, ADR-003). Code asks a ShippingProvider, never a
 * courier or aggregator directly, and several can be active at once (e.g.
 * two aggregators by PIN code, plus self-ship). Each provider:
 * - books a shipment for a package (or, for `manual`, takes the courier,
 *   AWB and tracking link our team typed in);
 * - maps its own status codes to our normalised events (lifecycles §3); the
 *   raw code is kept on every event for support.
 * Providers that call a vendor API must use `withTimeout` on every call and
 * verify webhook signatures. No vendor is connected yet; Shiprocket and
 * others plug in here later without touching workflows, routes or pages.
 * `self_ship` is a seller sending a package with their own courier (#115).
 */

export type ShipmentDetails = { courier_name: string; awb: string; tracking_url: string }

export type ProviderEvent = { event: ShipmentEventCode; raw_code: string }

export interface ShippingProvider {
  id: string
  /** Books (or, for manual, accepts) the shipment for one package. */
  book(input: { order_id: string; details?: Partial<ShipmentDetails> }): Promise<ShipmentDetails>
  /** Maps one of the provider's own status codes to a normalised event; null when it means nothing to us. */
  normalise(rawCode: string): ProviderEvent | null
}

/** Plain text only (no markup), so it is safe on pages, emails and the invoice. */
const plain = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[<>\u0000-\u001f]/.test(v), "Use plain text.")

export const ManualShipmentDetails = z
  .object({
    courier_name: plain(60),
    // Courier AWB / tracking numbers: letters, digits and dashes.
    awb: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{4,40}$/, "Enter the AWB (tracking) number: 4 to 40 letters, digits or dashes."),
    tracking_url: z
      .string()
      .trim()
      .max(500)
      .url("Enter the courier's tracking link.")
      .refine((u) => /^https:\/\//i.test(u), "The tracking link must start with https://"),
  })
  .strict()

/** Our team enters the courier's details in admin and moves the steps by hand. */
export const manualShippingProvider: ShippingProvider = {
  id: "manual",
  async book({ details }) {
    const parsed = ManualShipmentDetails.safeParse(details ?? {})
    if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues[0]?.message ?? "Check the courier details.")
    return parsed.data
  },
  normalise(rawCode) {
    // The manual provider's codes are our own event names.
    return (SHIPMENT_EVENTS as readonly string[]).includes(rawCode) ? { event: rawCode as ShipmentEventCode, raw_code: rawCode } : null
  },
}

/** A seller's own courier: the name and tracking number are required, the link is not (small couriers have none). */
const hostIsPlain = (v: string) => {
  try {
    const u = new URL(v)
    return !u.username && !u.password
  } catch {
    return false
  }
}
export const SelfShipDetails = ManualShipmentDetails.extend({
  // No "https://courier.com@elsewhere": the shopper must see where it really goes.
  tracking_url: ManualShipmentDetails.shape.tracking_url.refine(hostIsPlain, "Paste the courier's own tracking link.").optional(),
}).strict()

/** The seller sends it with their own courier (#115); our team moves the later steps, as for `manual`. */
export const selfShipProvider: ShippingProvider = {
  id: "self_ship",
  async book({ details }) {
    const parsed = SelfShipDetails.safeParse(details ?? {})
    if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues[0]?.message ?? "Check the courier details.")
    return { ...parsed.data, tracking_url: parsed.data.tracking_url ?? "" }
  },
  normalise: manualShippingProvider.normalise,
}

const PROVIDERS: Record<string, ShippingProvider> = { [manualShippingProvider.id]: manualShippingProvider, [selfShipProvider.id]: selfShipProvider }

export const SHIPPING_PROVIDER_IDS = Object.keys(PROVIDERS)

export function shippingProvider(id: string): ShippingProvider {
  const p = PROVIDERS[id]
  if (!p) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Unknown shipping provider ${id}.`)
  return p
}

/** For providers that call out: every external call gets a timeout (CLAUDE.md). */
export async function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  return run(AbortSignal.timeout(ms))
}
