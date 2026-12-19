"use server"

import { sdk } from "@lib/config"

export type DeliveryCheck =
  | { ok: true; deliverable: true; arrives_from: string; arrives_to: string }
  | { ok: true; deliverable: false }
  | { ok: false; message: string }

const PIN = /^[1-8]\d{5}$/
const ID = /^prod_[A-Za-z0-9]{1,60}$/

/** "Check delivery" on the product page (#150, API #87). */
export async function checkDelivery(productId: string, pincode: string): Promise<DeliveryCheck> {
  const pin = String(pincode).trim()
  if (!PIN.test(pin)) return { ok: false, message: "Enter a 6-digit PIN code." }
  if (!ID.test(productId)) return { ok: false, message: "We couldn't check delivery right now. Please try again." }
  try {
    const r = await sdk.client.fetch<{ deliverable: boolean; arrives_from?: string; arrives_to?: string }>(`/store/v1/products/${productId}/delivery`, {
      query: { pincode: pin },
      cache: "no-store",
    })
    return r.deliverable && r.arrives_from && r.arrives_to ? { ok: true, deliverable: true, arrives_from: r.arrives_from, arrives_to: r.arrives_to } : { ok: true, deliverable: false }
  } catch (e) {
    const status = (e as { status?: number }).status
    if (status === 429) return { ok: false, message: "Too many checks. Please wait a minute and try again." }
    if (status === 400) return { ok: false, message: "Enter a 6-digit PIN code." }
    return { ok: false, message: "We couldn't check delivery right now. Please try again." }
  }
}
