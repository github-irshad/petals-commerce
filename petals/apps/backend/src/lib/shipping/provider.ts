import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { SHIPMENT_EVENTS, type AttentionReason, type NdrReason, type ShipmentEventCode } from "./status"

/*
 * Shipping providers (#91, ADR-003). Code asks a ShippingProvider, never a
 * courier or aggregator directly, and several can be active at once (e.g.
 * two aggregators by PIN code, plus self-ship). Each provider:
 * - books a shipment for a package (or, for `manual`, takes the courier,
 *   AWB and tracking link our team typed in);
 * - maps its own status codes to our normalised events (lifecycles §3); the
 *   raw code is kept on every event for support.
 * Providers that call a vendor API must use `withTimeout` on every call and
 * verify their webhooks. Providers are listed in registry.ts; a new one
 * plugs in there without touching workflows, routes or pages.
 * `self_ship` is a seller sending a package with their own courier (#115).
 */

export type ShipmentDetails = { courier_name: string; awb: string; tracking_url: string; /** What the courier costs us, when it says so. */ price?: number | null }

/** `attention`: why our team must look at it, only with `needs_attention`. */
export type ProviderEvent = { event: ShipmentEventCode; raw_code: string; attention?: AttentionReason }

type Address = { name: string; phone: string; address_1: string; address_2: string | null; city: string; state: string; pincode: string }

/** One packed package, as a courier needs it. `value` is what the courier collects when `cod`. */
export type Parcel = {
  order_id: string
  ordered_on: string
  from: Address
  to: Address
  box: { weight_g: number; length_cm: number; width_cm: number; height_cm: number }
  items: { title: string; sku: string; quantity: number; unit_price: number }[]
  value: number
  cod: boolean
  avoid_couriers: string[]
}

/** One courier that would take a parcel, and its price. `id` is the provider's own. */
export type CourierOption = { id: string; name: string; price: number; delivery_days: number | null; rating: number | null; by: "road" | "air" | null }

/** A booking that didn't happen: the full reason is for our team, `forSeller` is what a seller can use. */
export class BookingError extends MedusaError {
  constructor(message: string, public readonly forSeller = "This courier couldn't be booked just now. Nothing was booked twice. Try again, or choose another courier.") {
    super(MedusaError.Types.NOT_ALLOWED, message)
  }
  /** What a seller is told: nothing about the provider or our account with it. */
  toSeller() {
    return new MedusaError(MedusaError.Types.NOT_ALLOWED, this.forSeller)
  }
}

/** What a tracking message says about one parcel, oldest step first. */
export type TrackingUpdate = { awb: string; steps: { raw_code: string; occurred_at: string; ndr_reason: NdrReason | null }[]; /** Its codes we have no meaning for: logged, nothing changes. */ unknown: string[] }

/** A provider that books couriers for us and sends their tracking. */
export type CourierBooking = {
  name: string
  /** Its address: POST /hooks/v1/delivery-updates/<webhook_key>. */
  webhook_key: string
  /** Set up on this server? */
  ready(): boolean
  /** Couriers that take this parcel and aren't on its avoid list, cheapest first. */
  options(parcel: Parcel): Promise<CourierOption[]>
  cancel(awb: string): Promise<void>
  isGenuine(headers: Record<string, unknown>): boolean
  readUpdate(body: unknown): TrackingUpdate | null
}

export interface ShippingProvider {
  id: string
  /** Books (or, for manual, accepts) the shipment for one package. Safe to repeat: never books the same parcel twice. */
  book(input: { order_id: string; details?: Partial<ShipmentDetails>; parcel?: Parcel; /** One of its `options`; the cheapest when left out. */ courier_id?: string }): Promise<ShipmentDetails>
  courier?: CourierBooking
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

/** For providers that call out: every external call gets a timeout (CLAUDE.md). */
export async function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  return run(AbortSignal.timeout(ms))
}
