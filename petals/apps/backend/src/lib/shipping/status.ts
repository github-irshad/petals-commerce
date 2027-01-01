/*
 * Package status and delivery events (#91; docs/lifecycles.md §0, §2, §3).
 * Pure rules, no database: which status a normalised delivery event leads
 * to, and which moves are allowed. Every shipping provider (our manual
 * provider today; aggregators and couriers later, ADR-003) is mapped to the
 * same event list, so these rules never depend on a vendor.
 */

export const PACKAGE_STATUSES = [
  "placed",
  "accepted",
  "ready_to_ship",
  "shipped",
  "out_for_delivery",
  "delivered",
  "delivery_failed",
  "rto",
  "rto_delivered",
  "lost_or_damaged",
  "cancelled",
] as const
export type TrackedStatus = (typeof PACKAGE_STATUSES)[number]

/** Normalised delivery events (lifecycles §3). */
export const SHIPMENT_EVENTS = [
  "pickup_scheduled",
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "delivery_attempted",
  "rto_initiated",
  "rto_in_transit",
  "rto_delivered",
  "lost",
  "damaged",
  "cancelled_by_courier",
  // Something our team must look at; the status stays (EC-309).
  "needs_attention",
] as const
export type ShipmentEventCode = (typeof SHIPMENT_EVENTS)[number]

/** The package status after each event (lifecycles §3). */
export const EVENT_STATUS: Record<Exclude<ShipmentEventCode, "needs_attention">, TrackedStatus> = {
  pickup_scheduled: "ready_to_ship",
  picked_up: "shipped",
  in_transit: "shipped",
  out_for_delivery: "out_for_delivery",
  delivered: "delivered",
  delivery_attempted: "delivery_failed",
  rto_initiated: "rto",
  rto_in_transit: "rto",
  rto_delivered: "rto_delivered",
  lost: "lost_or_damaged",
  damaged: "lost_or_damaged",
  // The seller re-books; the package stays ready to ship.
  cancelled_by_courier: "ready_to_ship",
}

/** Allowed moves, exactly the lifecycles §2 diagram. Anything else is rejected. */
export const ALLOWED_MOVES: Record<TrackedStatus, TrackedStatus[]> = {
  placed: ["accepted", "cancelled"],
  accepted: ["ready_to_ship", "cancelled"],
  ready_to_ship: ["shipped", "cancelled"],
  shipped: ["out_for_delivery", "lost_or_damaged"],
  out_for_delivery: ["delivered", "delivery_failed"],
  delivery_failed: ["out_for_delivery", "rto"],
  rto: ["rto_delivered"],
  rto_delivered: [],
  lost_or_damaged: [],
  delivered: [],
  cancelled: [],
}

/**
 * Sellers accept (#113) and pack (#115) in the Seller Centre. Our team's
 * "Shipped" step in admin can still cover both, for a seller who can't use
 * it. Sellers themselves never skip a step (`assertSellerCanShip`).
 */
export const INTERIM_MOVES: Partial<Record<TrackedStatus, TrackedStatus[]>> = {
  placed: ["shipped"],
  accepted: ["shipped"],
}

/**
 * Couriers skip scans: a parcel can be reported delivered, failed or on its
 * way back without the steps between (EC-309). Their updates may make these
 * moves too; people still go one step at a time.
 */
export const COURIER_MOVES: Partial<Record<TrackedStatus, TrackedStatus[]>> = {
  shipped: ["delivered", "delivery_failed", "rto"],
  out_for_delivery: ["rto", "lost_or_damaged"],
  delivery_failed: ["delivered", "lost_or_damaged"],
  rto: ["lost_or_damaged"],
}

/** Why a parcel needs our team, in our words; each provider maps its own codes to these. */
export const ATTENTION_REASONS = {
  pickup_failed: "The courier didn't pick it up",
  on_hold: "The courier is holding it",
  untraceable: "The courier can't find it right now",
  recipient_issue: "A problem with the shopper's details or availability",
  return_requested: "The courier asked to send it back",
  partly_delivered: "Only part of it was delivered. Decide on the refund",
} as const
export type AttentionReason = keyof typeof ATTENTION_REASONS

/** Nothing more happens to a package in these. */
const ENDED: TrackedStatus[] = ["delivered", "rto_delivered", "lost_or_damaged", "cancelled"]

/** Events that only confirm the status the package is already in (recorded, no move). */
const CONFIRMING: ShipmentEventCode[] = ["in_transit", "rto_in_transit", "pickup_scheduled", "cancelled_by_courier"]

export type MoveResult =
  | { ok: true; status: TrackedStatus; moved: boolean }
  | { ok: false; reason: string }

export const STATUS_WORDS: Record<TrackedStatus, string> = {
  placed: "placed",
  accepted: "accepted",
  ready_to_ship: "packed",
  shipped: "shipped",
  out_for_delivery: "out for delivery",
  delivered: "delivered",
  delivery_failed: "a failed delivery",
  rto: "returning to the seller",
  rto_delivered: "back with the seller",
  lost_or_damaged: "lost or damaged",
  cancelled: "cancelled",
}

export function canMove(from: TrackedStatus, to: TrackedStatus, byCourier = false): boolean {
  return ALLOWED_MOVES[from].includes(to) || !!INTERIM_MOVES[from]?.includes(to) || (byCourier && !!COURIER_MOVES[from]?.includes(to))
}

/**
 * Where an event takes a package from `current`. Events never move a
 * package backwards: an event for the status it is already in is recorded
 * without a move only when it just confirms it (in transit, RTO in transit);
 * anything else not in the allowed moves is rejected.
 */
export function nextStatus(current: TrackedStatus, event: ShipmentEventCode, byCourier = false): MoveResult {
  if (event === "needs_attention") {
    return ENDED.includes(current) ? { ok: false, reason: `This package is already ${STATUS_WORDS[current]}.` } : { ok: true, status: current, moved: false }
  }
  const target = EVENT_STATUS[event]
  if (target === current) {
    if (CONFIRMING.includes(event)) return { ok: true, status: current, moved: false }
    return { ok: false, reason: `This package is already ${STATUS_WORDS[current]}.` }
  }
  if (!canMove(current, target, byCourier)) {
    return { ok: false, reason: `A package that is ${STATUS_WORDS[current]} can't become ${STATUS_WORDS[target]}.` }
  }
  return { ok: true, status: target, moved: true }
}

/** The steps our team can take next by hand (admin), as events. */
export const MANUAL_STEPS = ["picked_up", "out_for_delivery", "delivered", "delivery_attempted", "rto_initiated", "rto_delivered", "lost", "damaged"] as const
export type ManualStep = (typeof MANUAL_STEPS)[number]

export function manualStepsFrom(current: TrackedStatus): ManualStep[] {
  return MANUAL_STEPS.filter((e) => nextStatus(current, e).ok)
}

/** Why a delivery attempt failed (NDR), as couriers report it. */
export const NDR_REASONS = {
  not_home: "Shopper not at home",
  refused: "Shopper refused the parcel",
  wrong_address: "Address wrong or incomplete",
  unreachable: "Shopper's phone not reachable",
  rescheduled: "Shopper asked for another day",
  cod_not_ready: "Cash not ready (COD)",
  courier_refused: "Courier wouldn't deliver to the door",
  other: "Other reason",
} as const
export type NdrReason = keyof typeof NDR_REASONS
