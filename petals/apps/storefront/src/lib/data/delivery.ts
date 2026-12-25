"use server"

import { sdk } from "@lib/config"
import { getAuthHeaders } from "./cookies"

export type DeliveryCheck =
  | { ok: true; deliverable: true; arrives_from: string; arrives_to: string }
  | { ok: true; deliverable: false; back_on?: string }
  | { ok: false; message: string }

const PIN = /^[1-8]\d{5}$/
const ID = /^prod_[A-Za-z0-9]{1,60}$/

/** "Check delivery" on the product page (#150, API #87). */
export async function checkDelivery(productId: string, pincode: string): Promise<DeliveryCheck> {
  const pin = String(pincode).trim()
  if (!PIN.test(pin)) return { ok: false, message: "Enter a 6-digit PIN code." }
  if (!ID.test(productId)) return { ok: false, message: "We couldn't check delivery right now. Please try again." }
  try {
    const r = await sdk.client.fetch<{ deliverable: boolean; arrives_from?: string; arrives_to?: string; back_on?: string }>(`/store/v1/products/${productId}/delivery`, {
      query: { pincode: pin },
      cache: "no-store",
    })
    return r.deliverable && r.arrives_from && r.arrives_to ? { ok: true, deliverable: true, arrives_from: r.arrives_from, arrives_to: r.arrives_to } : { ok: true, deliverable: false, back_on: r.back_on }
  } catch (e) {
    const status = (e as { status?: number }).status
    if (status === 429) return { ok: false, message: "Too many checks. Please wait a minute and try again." }
    if (status === 400) return { ok: false, message: "Enter a 6-digit PIN code." }
    return { ok: false, message: "We couldn't check delivery right now. Please try again." }
  }
}

export type BagPackageLine = { line_item_id: string; brand: string | null; returnable: boolean }
export type BagPackage = {
  seller_name: string | null
  seller_city: string | null
  line_item_ids: string[]
  lines: BagPackageLine[]
} & (
  | { deliverable: true; amount: number; arrives_from: string; arrives_to: string; zone: string }
  | { deliverable: false; reason: "no_address" | "not_serviced" | "too_heavy" }
  // The seller is on vacation; back_on is their first day back (#116)
  | { deliverable: false; reason: "seller_away"; back_on: string }
)
export type BagDelivery = {
  deliverable: boolean
  reason?: "no_address" | "empty" | "not_serviced" | "too_heavy" | "seller_away"
  total: number
  /** Cash on delivery fee inside `total` while the bag is on COD (#89). */
  cod_fee?: number
  pincode: string | null
  packages: BagPackage[]
}

const CART = /^cart_[A-Za-z0-9]{1,60}$/

/**
 * The bag's packages, one per seller, with each package's delivery charge and
 * dates once there is a PIN code (#88, API GET /store/v1/carts/:id/delivery).
 * `pincode` previews a bag with no address yet; the bag's own address wins.
 * Returns null when it can't be loaded, so the page can still show the bag.
 */
export async function getBagDelivery(cartId: string, pincode?: string | null): Promise<BagDelivery | null> {
  if (!CART.test(cartId)) return null
  const pin = pincode && PIN.test(String(pincode).trim()) ? String(pincode).trim() : undefined
  try {
    const r = await sdk.client.fetch<{ delivery: BagDelivery }>(`/store/v1/carts/${cartId}/delivery`, {
      query: pin ? { pincode: pin } : {},
      headers: { ...(await getAuthHeaders()) },
      cache: "no-store",
    })
    return r.delivery
  } catch {
    return null
  }
}
