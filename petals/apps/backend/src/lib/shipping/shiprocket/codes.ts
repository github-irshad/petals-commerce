import type { AttentionReason, NdrReason, ShipmentEventCode } from "../status"

/*
 * Shiprocket's shipment status ids, mapped to our events (EC-309;
 * https://apidocs.shiprocket.in/guides/tracking-statuses/, read 1 Jan 2027).
 * These are `shipment_status_id` and a scan's `sr-status`. A webhook's
 * `current_status_id` is another list (15 means something else there), so it
 * is never read. Some ids change no status but call our team (ATTENTION), and
 * the early ones (QUIET) say nothing new. Any other id is logged and ignored.
 */
const EVENTS: Record<number, ShipmentEventCode> = {
  3: "pickup_scheduled",
  15: "pickup_scheduled",
  19: "pickup_scheduled",
  42: "picked_up",
  6: "in_transit",
  18: "in_transit",
  22: "in_transit",
  38: "in_transit",
  39: "in_transit",
  51: "in_transit",
  55: "in_transit",
  17: "out_for_delivery",
  7: "delivered",
  21: "delivery_attempted",
  9: "rto_initiated",
  40: "rto_in_transit",
  41: "rto_in_transit",
  46: "rto_in_transit",
  78: "rto_in_transit",
  10: "rto_delivered",
  14: "rto_delivered",
  12: "lost",
  24: "damaged",
  25: "damaged",
  44: "damaged",
  8: "cancelled_by_courier",
}

const ATTENTION: Record<number, AttentionReason> = {
  13: "pickup_failed",
  20: "pickup_failed",
  73: "on_hold",
  74: "return_requested",
  76: "untraceable",
  77: "recipient_issue",
  23: "partly_delivered",
}
/** AWB assigned, label generated, pickup generated, pickup queued or booked, manifest generated, pending, cancelling asked for. */
const QUIET = [1, 2, 4, 5, 11, 16, 27, 52]

const number = (id: string) => (/^\d{1,3}$/.test(id) ? Number(id) : -1)
export const attentionOfStatus = (id: string) => ATTENTION[number(id)] ?? null
export const eventOfStatus = (id: string): ShipmentEventCode | null => EVENTS[number(id)] ?? (attentionOfStatus(id) ? "needs_attention" : null)
/** A status id we have no meaning for ("NA" and empty ones aren't ids). */
export const isUnknownStatus = (id: string) => number(id) > 0 && !eventOfStatus(id) && !QUIET.includes(number(id))

/*
 * Why a delivery failed. Shiprocket sends words and a code, but its
 * documentation has no list of the codes, so this reads the words. "Refused"
 * costs a prepaid shopper the courier charges (#267), so it is matched only
 * when the words name a refusal by the customer; anything unclear is "other", which doesn't.
 */
const REASONS: [RegExp, NdrReason][] = [
  [/(customer|buyer|consignee|recipient|receiver)\s+(has\s+)?(refused|rejected|denied)|(refused|rejected)\s+by\s+(the\s+)?(customer|buyer|consignee|recipient|receiver)/i, "refused"],
  [/reschedul|future delivery|deliver(y)? later|another day/i, "rescheduled"],
  [/\b(cod|cash|payment|amount)\b.*not ready/i, "cod_not_ready"],
  [/address|pin ?code|landmark/i, "wrong_address"],
  [/not (reachable|contactable|answering)|unreachable|uncontactable|phone|mobile|no response/i, "unreachable"],
  [/not available|unavailable|not at home|door (locked|closed)|premises closed|(office|shop) closed/i, "not_home"],
  [/out of delivery area|\boda\b|self[- ]collect/i, "courier_refused"],
]
export const ndrReasonOf = (words: string): NdrReason => REASONS.find(([re]) => re.test(words))?.[1] ?? "other"
