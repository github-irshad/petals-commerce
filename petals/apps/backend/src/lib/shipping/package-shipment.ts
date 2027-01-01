import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { ORDER_CARE_MODULE } from "../../modules/order-care"
import type OrderCareModuleService from "../../modules/order-care/service"
import { PACKAGE_TRACKING_MODULE } from "../../modules/package-tracking"
import type PackageTrackingModuleService from "../../modules/package-tracking/service"
import { loadPackage, type PackageInfo } from "../order-care/package"
import { assertCourierAllowed, avoidedCouriersFor } from "./pincode-rules"
import { parcelToBook } from "./booking"
import { BookingError, ManualShipmentDetails, type ShipmentDetails } from "./provider"
import { bookingProviders, shippingProvider } from "./registry"
import { ATTENTION_REASONS, manualStepsFrom, NDR_REASONS, nextStatus, type AttentionReason, type ManualStep, type ShipmentEventCode, type TrackedStatus } from "./status"

/*
 * Planning one delivery event for a package (#91): read fresh (under the
 * bag lock), check the move is allowed (lifecycles §2, §3) and work out what
 * Medusa must do to stay in step (fulfil and ship, or mark delivered).
 */

type Row = Record<string, any>

const ORDER_ID = /^order_[A-Za-z0-9]{1,60}$/
const note = z.string().trim().max(300).refine((v) => !/[<>]/.test(v), "Use plain text.").optional()
/** An event time typed in admin: not in the future, not before the order. Default: now. */
const when = z.string().datetime({ offset: true }).optional()

/** POST /admin/v1/packages/:id/shipment: our team marks the package shipped with the courier's details. */
export const AdminShipPackage = ManualShipmentDetails.extend({
  occurred_at: when,
  note,
  /** The parcel is already with a courier the PIN-code rules avoid (#117). */
  ignore_courier_rule: z.literal(true).optional(),
}).strict()

/** POST /admin/v1/packages/:id/shipment/events: the next step, by hand. */
export const AdminShipmentStep = z
  .object({
    step: z.enum(["out_for_delivery", "delivered", "delivery_attempted", "rto_initiated", "rto_delivered", "lost", "damaged"]),
    ndr_reason: z.enum(Object.keys(NDR_REASONS) as [keyof typeof NDR_REASONS]).optional(),
    occurred_at: when,
    note,
  })
  .strict()
  .refine((v) => v.step !== "delivery_attempted" || !!v.ndr_reason, { message: "Choose why the delivery failed.", path: ["ndr_reason"] })
  .refine((v) => v.step === "delivery_attempted" || !v.ndr_reason, { message: "A reason is only for a failed delivery.", path: ["ndr_reason"] })

export type ShipmentEventInput = {
  order_id: string
  event: ShipmentEventCode
  provider: string
  /** The provider's own code (kept for support); manual: the event name. */
  raw_code?: string
  /** Courier, AWB and tracking link: needed when it ships. */
  details?: Partial<ShipmentDetails>
  ndr_reason?: string | null
  /** With needs_attention: why. */
  attention?: AttentionReason | null
  /** Booking: the courier chosen from the provider's options; the cheapest when left out. */
  courier_id?: string
  note?: string | null
  occurred_at?: string | null
  actor_type: "admin" | "provider" | "seller"
  actor_id: string | null
  /** Our team confirmed a courier the PIN-code rules avoid (#117). */
  ignore_courier_rule?: boolean
  /** Required when the actor is a seller: the package must be theirs. */
  seller_id?: string
}

export type ShipmentPlan = {
  order_id: string
  cart_id: string
  seller_id: string | null
  provider: string
  event: ShipmentEventCode
  raw_code: string
  from: TrackedStatus
  to: TrackedStatus
  moved: boolean
  /** An identical event was recorded before: nothing to do. */
  duplicate: boolean
  shipment_id: string | null
  details: ShipmentDetails
  /** A first or new booking: the shipment row takes this provider, courier and AWB. */
  new_details: boolean
  ndr_reason: string | null
  attention: AttentionReason | null
  note: string | null
  occurred_at: string
  idempotency_key: string
  actor_type: ShipmentEventInput["actor_type"]
  actor_id: string | null
  /** What Medusa must do to stay in step. */
  medusa: { action: "ship"; items: { id: string; quantity: number }[]; unshipped_fulfillment_ids: string[] } | { action: "deliver"; fulfillment_ids: string[] } | null
}

/** The status a package is in for shipping, from its shipment row or (before it ships) from Medusa. */
export function trackedStatusOf(pkg: Pick<PackageInfo, "status">, shipment: Row | null | undefined): TrackedStatus {
  if (pkg.status === "cancelled") return "cancelled"
  if (pkg.status === "return_requested" || pkg.status === "returned") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This package has a return; its delivery steps are finished.")
  }
  if (shipment?.package_status) return shipment.package_status as TrackedStatus
  switch (pkg.status) {
    case "accepted":
      return "accepted"
    case "packed":
      return "ready_to_ship"
    case "shipped":
    case "delivered":
      return pkg.status
    default:
      return "placed"
  }
}

export async function loadShipment(container: MedusaContainer, orderId: string) {
  const svc = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
  const [row] = await svc.listPackageShipments({ order_id: orderId }, { take: 1 })
  return (row as Row | undefined) ?? null
}

export async function planShipmentEvent(container: MedusaContainer, input: ShipmentEventInput, now = new Date()): Promise<ShipmentPlan> {
  if (!ORDER_ID.test(input.order_id ?? "")) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Package not found.")
  const pkg = await loadPackage(container, input.order_id)
  if (!pkg) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not a package of a grouped order.")
  // Ownership again under the lock: someone else's package is "not found".
  if (input.actor_type === "seller" && (!input.seller_id || pkg.seller_id !== input.seller_id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found.")
  const row = await loadShipment(container, input.order_id)
  // A cancelled booking no longer counts: the package can be booked or shipped another way.
  const shipment = row?.booking_cancelled_at ? null : row
  const provider = shippingProvider(shipment?.provider ?? input.provider)
  // Our team can move any package's steps by hand, whoever ships it.
  if (shipment && shipment.provider !== input.provider && input.actor_type !== "admin") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This package is handled by another shipping provider.")
  }
  const from = trackedStatusOf(pkg, row)
  if (input.actor_type === "seller") {
    if (input.event === "picked_up") await assertSellerCanShip(container, pkg, from)
    // Booking is checked in parcelToBook; a seller records nothing else.
    else if (input.event !== "pickup_scheduled") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Our team records that step.")
  }

  let details: ShipmentDetails
  if (shipment) {
    if (input.event === "pickup_scheduled" && input.actor_type !== "provider") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A courier is already booked for this package.")
    if (input.event === "cancelled_by_courier" && input.actor_type === "admin") {
      if (from !== "ready_to_ship" || !provider.courier) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The courier can only be cancelled before it picks up the parcel.")
      await provider.courier.cancel(shipment.awb)
    }
    details = { courier_name: shipment.courier_name, awb: shipment.awb, tracking_url: shipment.tracking_url ?? "" }
  } else if (input.event === "picked_up") {
    details = await provider.book({ order_id: pkg.order_id, details: input.details })
    // A courier we book follows the PIN-code rules (#117); a seller's own courier is their choice.
    if (input.actor_type !== "seller" && !input.ignore_courier_rule) await assertCourierAllowed(container, pkg.order_id, details.courier_name)
  } else if (input.event === "pickup_scheduled" && input.actor_type !== "provider" && provider.courier) {
    // Last check before the booking, which costs money: under the lock, on fresh data.
    const parcel = await parcelToBook(container, pkg, from)
    try {
      details = await provider.book({ order_id: pkg.order_id, parcel, courier_id: input.courier_id })
    } catch (e) {
      if (input.actor_type !== "seller" || !(e instanceof BookingError)) throw e
      container.resolve(ContainerRegistrationKeys.LOGGER).error(`Booking a courier for ${pkg.order_id} failed: ${e.message}`)
      throw e.toSeller()
    }
  } else {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Mark the package shipped first, with the courier and AWB.")
  }

  const occurred = input.occurred_at ? new Date(input.occurred_at) : now
  if (Number.isNaN(occurred.getTime())) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Enter a valid time.")
  if (occurred.getTime() > now.getTime() + 5 * 60_000) throw new MedusaError(MedusaError.Types.INVALID_DATA, "The time can't be in the future.")
  const ndr = input.event === "delivery_attempted" ? input.ndr_reason ?? "other" : null
  if (ndr && !(ndr in NDR_REASONS)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose why the delivery failed.")

  const idempotency_key = `${provider.id}:${details.awb}:${input.event}:${occurred.toISOString()}`
  const base = {
    order_id: pkg.order_id,
    cart_id: pkg.cart_id,
    seller_id: pkg.seller_id,
    provider: provider.id,
    event: input.event,
    raw_code: (input.raw_code ?? input.event).slice(0, 100),
    from,
    shipment_id: (row?.id as string | undefined) ?? null,
    details,
    new_details: !shipment,
    ndr_reason: ndr,
    attention: input.event === "needs_attention" ? input.attention ?? "on_hold" : null,
    note: input.note ?? (details.price ? `${details.courier_name}, ₹${details.price}` : null),
    occurred_at: occurred.toISOString(),
    idempotency_key,
    actor_type: input.actor_type,
    actor_id: input.actor_id,
  }
  if (shipment) {
    const svc = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
    const [seen] = await svc.listShipmentEvents({ idempotency_key }, { take: 1, select: ["id"] })
    // Events can arrive twice: each is applied once (lifecycles §3).
    if (seen) return { ...base, to: from, moved: false, duplicate: true, medusa: null }
  }

  const move = nextStatus(from, input.event, input.actor_type === "provider")
  if (!move.ok) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, move.reason)

  let medusa: ShipmentPlan["medusa"] = null
  if (move.moved && move.status === "shipped") {
    medusa = {
      action: "ship",
      items: pkg.items.map((i) => ({ id: i.id, quantity: i.quantity })),
      unshipped_fulfillment_ids: pkg.fulfillments.filter((f) => !f.shipped_at).map((f) => f.id),
    }
  } else if (move.moved && move.status === "delivered") {
    const ids = await shippedUndeliveredFulfilments(container, pkg.order_id)
    medusa = ids.length ? { action: "deliver", fulfillment_ids: ids } : null
  }
  return { ...base, to: move.status, moved: move.moved, duplicate: false, medusa }
}

/** A seller marks only their packed, self-shipped package shipped (#115), and not while the shopper is asking to cancel it. */
async function assertSellerCanShip(container: MedusaContainer, pkg: PackageInfo, from: TrackedStatus) {
  const no = (m: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, m)
  if (from === "placed" || from === "accepted") throw no("Pack this order first.")
  if (from !== "ready_to_ship") throw no("This order has already moved on.")
  const tracking = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
  const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
  const [[packing], [request]] = await Promise.all([
    tracking.listPackagePackings({ order_id: pkg.order_id }, { take: 1 }),
    care.listPackageCancellations({ order_id: pkg.order_id, status: "requested" }, { take: 1, select: ["id"] }),
  ])
  if (packing?.method !== "self_ship") throw no("This order ships with our courier, so we add the tracking. Switch it to self-ship first.")
  if (request) throw no("The shopper asked to cancel this order. Wait for our team's decision before you ship it.")
}

async function shippedUndeliveredFulfilments(container: MedusaContainer, orderId: string): Promise<string[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "fulfillments.id", "fulfillments.shipped_at", "fulfillments.delivered_at", "fulfillments.canceled_at"],
    filters: { id: orderId },
  })
  return (((data[0] as Row | undefined)?.fulfillments ?? []) as Row[]).filter((f) => f && f.shipped_at && !f.delivered_at && !f.canceled_at).map((f) => f.id as string)
}

/** The shipment row's changes for a move: the new status and the step's time. */
export function shipmentPatch(plan: ShipmentPlan, attempts: number): Record<string, unknown> {
  const t = new Date(plan.occurred_at)
  const patch: Record<string, unknown> = { package_status: plan.to, last_event_at: t, attention: plan.attention }
  if (plan.new_details) Object.assign(patch, { provider: plan.provider, courier_name: plan.details.courier_name, awb: plan.details.awb, tracking_url: plan.details.tracking_url || null, booking_cancelled_at: null })
  if (plan.event === "cancelled_by_courier") patch.booking_cancelled_at = t
  if (!plan.moved) return patch
  switch (plan.to) {
    case "shipped":
      patch.shipped_at = t
      break
    case "out_for_delivery":
      patch.out_for_delivery_at = t
      break
    case "delivered":
      patch.delivered_at = t
      break
    case "delivery_failed":
      patch.failed_at = t
      patch.attempts = attempts + 1
      patch.ndr_reason = plan.ndr_reason
      break
    case "rto":
      patch.rto_at = t
      break
    case "rto_delivered":
      patch.rto_delivered_at = t
      break
    case "lost_or_damaged":
      patch.lost_at = t
      break
  }
  return patch
}

/** For the admin panel: the package's shipment, its events (newest first) and the steps our team can take now. */
export async function adminShipmentView(container: MedusaContainer, orderId: string) {
  const pkg = ORDER_ID.test(orderId ?? "") ? await loadPackage(container, orderId) : null
  if (!pkg) return null
  const svc = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
  const [shipment, [packing]] = await Promise.all([loadShipment(container, orderId), svc.listPackagePackings({ order_id: orderId }, { take: 1 })])
  const events = shipment ? await svc.listShipmentEvents({ order_id: orderId }, { order: { occurred_at: "DESC", created_at: "DESC" }, take: 100 }) : []
  let status: TrackedStatus | null = null
  let steps: ManualStep[] = []
  try {
    status = trackedStatusOf(pkg, shipment)
    steps = shipment && !shipment.booking_cancelled_at ? manualStepsFrom(status) : manualStepsFrom(status).filter((s) => s === "picked_up")
  } catch {
    status = null
  }
  const booked = shipment && !shipment.booking_cancelled_at
  const canBook = status === "ready_to_ship" && !booked && packing?.method === "platform"
  const avoid = steps.includes("picked_up") ? await avoidedCouriersFor(container, orderId) : { pincode: null, couriers: [] }
  return {
    order_id: orderId,
    status,
    // How the seller packed it (#115): the box, and whether we book the courier or they do.
    packing: packing
      ? {
          method: packing.method,
          weight_g: packing.weight_g,
          length_cm: packing.length_cm,
          width_cm: packing.width_cm,
          height_cm: packing.height_cm,
          chargeable_g: packing.chargeable_g,
          packed_at: packing.packed_at,
        }
      : null,
    shipment: shipment
      ? {
          id: shipment.id,
          provider: shipment.provider,
          courier_name: shipment.courier_name,
          awb: shipment.awb,
          tracking_url: shipment.tracking_url,
          package_status: shipment.package_status,
          attempts: shipment.attempts,
          ndr_reason: shipment.ndr_reason,
          shipped_at: shipment.shipped_at,
          delivered_at: shipment.delivered_at,
          booking_cancelled_at: shipment.booking_cancelled_at,
          attention: shipment.attention,
          attention_label: ATTENTION_REASONS[shipment.attention as AttentionReason] ?? null,
        }
      : null,
    events: (events as Row[]).map((e) => ({
      id: e.id,
      event: e.event,
      raw_code: e.raw_code,
      status_before: e.status_before,
      status_after: e.status_after,
      ndr_reason: e.ndr_reason,
      note: e.note,
      occurred_at: e.occurred_at,
      actor_type: e.actor_type,
      actor_id: e.actor_id,
    })),
    next_steps: steps,
    // Who can book a courier for it now (EC-309); empty when nobody is set up.
    book_with: canBook ? bookingProviders().map((p) => ({ id: p.id, name: p.courier.name })) : [],
    can_cancel_booking: status === "ready_to_ship" && !!booked && !!shippingProvider(shipment!.provider).courier,
    pincode: avoid.pincode,
    avoid_couriers: avoid.couriers,
  }
}
