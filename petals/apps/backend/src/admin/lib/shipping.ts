import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/* Package shipping and tracking (#91) through /admin/v1/packages/:id/shipment. */

export type ShipmentStatus = "placed" | "accepted" | "ready_to_ship" | "shipped" | "out_for_delivery" | "delivered" | "delivery_failed" | "rto" | "rto_delivered" | "lost_or_damaged" | "cancelled"
export type ManualStep = "picked_up" | "out_for_delivery" | "delivered" | "delivery_attempted" | "rto_initiated" | "rto_delivered" | "lost" | "damaged"
export type ShipmentEventRow = { id: string; event: string; raw_code: string; status_before: ShipmentStatus; status_after: ShipmentStatus; ndr_reason: string | null; note: string | null; occurred_at: string; actor_type: string; actor_id: string | null }
export type ShipmentPanel = {
  order_id: string
  status: ShipmentStatus | null
  packing: { method: "platform" | "self_ship"; weight_g: number; length_cm: number; width_cm: number; height_cm: number; chargeable_g: number; packed_at: string } | null
  shipment: { id: string; provider: string; courier_name: string; awb: string; tracking_url: string | null; package_status: ShipmentStatus; attempts: number; ndr_reason: string | null; shipped_at: string | null; delivered_at: string | null; booking_cancelled_at: string | null; attention: string | null; attention_label: string | null } | null
  events: ShipmentEventRow[]
  next_steps: ManualStep[]
  /** Providers that can book a courier for it now, and whether the booked one can still be cancelled (EC-309). */
  book_with: { id: string; name: string }[]
  can_cancel_booking: boolean
  /** Where it goes, and couriers not to book there (#117). */
  pincode: string | null
  avoid_couriers: { courier: string; why: "team" | "doorstep" }[]
}

export const STATUS_LABEL: Record<ShipmentStatus, string> = {
  placed: "Placed",
  accepted: "Accepted",
  ready_to_ship: "Packed",
  shipped: "Shipped",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  delivery_failed: "Delivery failed (NDR)",
  rto: "Returning to seller (RTO)",
  rto_delivered: "Back with the seller",
  lost_or_damaged: "Lost or damaged",
  cancelled: "Cancelled",
}
export const STEP_LABEL: Record<ManualStep, string> = {
  picked_up: "Shipped",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  delivery_attempted: "Delivery failed",
  rto_initiated: "Send back to seller (RTO)",
  rto_delivered: "Back with the seller",
  lost: "Lost in transit",
  damaged: "Damaged in transit",
}
export const NDR_REASONS: [string, string][] = [
  ["not_home", "Shopper not at home"],
  ["refused", "Shopper refused the parcel"],
  ["wrong_address", "Address wrong or incomplete"],
  ["unreachable", "Shopper's phone not reachable"],
  ["rescheduled", "Shopper asked for another day"],
  ["cod_not_ready", "Cash not ready (COD)"],
  ["courier_refused", "Courier wouldn't deliver to the door"],
  ["other", "Other reason"],
]

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = String(body?.message ?? "")
    throw new Error(/^Invalid request/i.test(msg) ? "Some values aren't in the right format." : msg || "Something went wrong. Please try again.")
  }
  return body as T
}

/** Parcels the courier reports a problem with (EC-309). */
export type ParcelProblem = { order_id: string; courier_name: string; awb: string; status: ShipmentStatus; attention: string; attention_label: string; since: string | null }
export const useParcelProblems = (limit: number, offset: number) =>
  useQuery({ queryKey: ["sbm-parcel-problems", limit, offset], queryFn: () => call<{ problems: ParcelProblem[]; count: number }>(`/admin/v1/parcel-problems?limit=${limit}&offset=${offset}`) })

export const useShipment = (orderId: string) =>
  useQuery({
    queryKey: ["sbm-shipment", orderId],
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/admin/v1/packages/${orderId}/shipment`, { credentials: "include" })
      if (res.status === 404) return null
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
      return (body as { shipment: ShipmentPanel }).shipment
    },
  })

export const useShipPackage = (orderId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: { courier_name: string; awb: string; tracking_url: string; note?: string; ignore_courier_rule?: true }) => call(`/admin/v1/packages/${orderId}/shipment`, { method: "POST", body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries(),
  })
}

/** Books a courier (with a provider) or cancels the booked one (without). */
export const useBooking = (orderId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (provider: string | null) => call(`/admin/v1/packages/${orderId}/shipment/booking`, provider ? { method: "POST", body: JSON.stringify({ provider }) } : { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries(),
  })
}

export const useShipmentStep = (orderId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: { step: Exclude<ManualStep, "picked_up">; ndr_reason?: string; note?: string }) => call(`/admin/v1/packages/${orderId}/shipment/events`, { method: "POST", body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries(),
  })
}
