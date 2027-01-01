/*
 * What shoppers see of a package's shipment (#91, lifecycles §2): courier
 * name, AWB and https tracking link, and the courier steps in the order
 * timeline (out for delivery, failed attempt with its reason, returning to
 * the seller, lost). Read from the order's `package_shipment` (read-only
 * link) in the same query as the order, so no extra queries.
 */

type Row = Record<string, any>
type Step = { key: string; label: string; at: string | null; done: boolean }

/** Enough to work out the package status (orders list, cancel and return rules). */
export const SHIPMENT_STATUS_FIELDS = ["package_shipment.package_status", "package_shipment.shipped_at", "package_shipment.delivered_at"]

/** Courier details and step times for the order detail. */
export const SHIPMENT_DETAIL_FIELDS = [
  "package_shipment.courier_name",
  "package_shipment.awb",
  "package_shipment.tracking_url",
  "package_shipment.booking_cancelled_at",
  "package_shipment.out_for_delivery_at",
  "package_shipment.failed_at",
  "package_shipment.rto_at",
  "package_shipment.rto_delivered_at",
  "package_shipment.lost_at",
  "package_shipment.attempts",
  "package_shipment.ndr_reason",
]

/** Why a delivery attempt failed, in the shopper's words. */
export const SHOPPER_NDR_TEXT: Record<string, string> = {
  not_home: "No one was at home",
  refused: "The parcel was refused",
  wrong_address: "The address was incomplete",
  unreachable: "The courier couldn't reach your phone",
  rescheduled: "Delivery moved to another day",
  cod_not_ready: "Cash wasn't ready",
  courier_refused: "The courier couldn't reach your door",
  other: "The courier couldn't deliver",
}

const at = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
const https = (u: unknown) => (typeof u === "string" && /^https:\/\//i.test(u) ? u : null)

/** Courier, AWB and link from our shipment; null before it ships. */
export function shipmentTracking(ship: Row | null | undefined): { number: string; url: string | null; courier: string | null } | null {
  if (!ship?.awb || ship.booking_cancelled_at) return null
  return { number: String(ship.awb), url: https(ship.tracking_url), courier: (ship.courier_name as string | null) ?? null }
}

/** The order timeline with the courier steps added; unchanged when the package has no shipment. */
export function shipmentTimeline(status: string, steps: Step[], ship: Row | null | undefined): Step[] {
  if (!ship?.package_status || status === "cancelled" || status === "return_requested" || status === "returned") return steps
  const base = (key: string) => steps.find((s) => s.key === key)
  const before = ["placed", "accepted", "packed", "shipped"].map(base).filter((s): s is Step => !!s)
  const delivered = base("delivered")
  const outAt = at(ship.out_for_delivery_at)
  const failedAt = at(ship.failed_at)
  const attempts = Number(ship.attempts ?? 0)
  const failed: Step | null =
    attempts > 0 && failedAt
      ? {
          key: "delivery_failed",
          label: `Delivery attempt failed${attempts > 1 ? ` (${attempts} tries)` : ""} · ${SHOPPER_NDR_TEXT[ship.ndr_reason as string] ?? SHOPPER_NDR_TEXT.other}`,
          at: failedAt,
          done: true,
        }
      : null
  const out = (done: boolean): Step => ({ key: "out_for_delivery", label: "Out for delivery", at: outAt, done })

  switch (status) {
    case "out_for_delivery":
    case "delivered":
    case "delivery_failed": {
      // A failed attempt shows before the latest "out for delivery" when it went out again.
      const outAgain = status !== "delivery_failed" && failed && outAt && failedAt && outAt > failedAt
      const middle = failed ? (outAgain ? [failed, out(true)] : [out(true), failed]) : [out(true)]
      return [...before, ...middle, ...(delivered ? [delivered] : [])]
    }
    case "rto":
    case "rto_delivered":
      return [
        ...before,
        ...(failed ? [failed] : []),
        { key: "rto", label: "Returning to seller", at: at(ship.rto_at), done: true },
        { key: "rto_delivered", label: "Back with the seller", at: at(ship.rto_delivered_at), done: status === "rto_delivered" },
      ]
    case "lost_or_damaged":
      return [...before, { key: "lost_or_damaged", label: "Lost or damaged in transit · we're sorting this out", at: at(ship.lost_at), done: true }]
    default:
      return steps
  }
}
