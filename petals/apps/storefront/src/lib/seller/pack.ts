import "server-only"
import type { SellerOrder } from "./orders"
import type { PackageField } from "./package-size"
import { backend, getSellerToken } from "./session"

/** Shape of GET /seller/v1/orders/:id (docs/api/openapi.json, #115). */
export type ShipMethod = "platform" | "self_ship"
/** ₹, for the order delivered and kept (#120). `you_get` is after our fees; `net` is also after TCS, with the delivery charge when the seller ships. */
export type SellerEarnings = {
  items: { title: string; quantity: number; total: number; percent: number; commission: number }[]
  sale_price: number
  /** Our part of a coupon, already inside sale_price (#266). */
  platform_discount: number
  commission_percent: number | null
  commission: number
  fixed_fee: number
  fee_gst_percent: number
  fee_gst: number
  you_get: number
  delivery_charge: number
  taxable_value: number
  tcs_percent: number
  tcs: number
  net: { platform: number; self_ship: number | null }
}
export type SellerPack = {
  order: SellerOrder
  packing: (Record<PackageField, number> & { method: ShipMethod; chargeable_weight: number; packed_at: string }) | null
  suggested: Record<PackageField, number | null>
  expected_weight: number
  volumetric_divisor: number
  max_weight: number
  can_self_ship: boolean
  can_pack: boolean
  can_ship: boolean
  /** Ours to ship and a courier can be chosen here (EC-309). */
  can_choose_courier: boolean
  cancel_requested: boolean
  ship_to: { name: string; company: string | null; address_1: string | null; address_2: string | null; city: string | null; state: string | null; postal_code: string | null; phone: string | null } | null
  address_prints: boolean | null
  has_gstin: boolean
  shipment: { courier_name: string; awb: string; tracking_url: string | null; pickup_failed: boolean } | null
  earnings: SellerEarnings | null
}

export async function getSellerPack(orderId: string): Promise<{ state: "ok"; data: SellerPack } | { state: "expired" } | { state: "not-found" } | { state: "error"; message: string }> {
  if (!/^order_[A-Za-z0-9]{1,60}$/.test(orderId)) return { state: "not-found" }
  const token = await getSellerToken()
  if (!token) return { state: "expired" }
  const res = await backend<SellerPack>(`/seller/v1/orders/${orderId}`, { token })
  if (res.ok) return { state: "ok", data: res.data }
  if (res.status === 401) return { state: "expired" }
  return res.status === 404 ? { state: "not-found" } : { state: "error", message: res.message }
}
