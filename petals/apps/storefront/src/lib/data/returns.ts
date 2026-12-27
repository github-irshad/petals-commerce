"use server"

import { sdk } from "@lib/config"
import { forwardedClient } from "@lib/forwarded-client"
import type { RefundCase, RefundTerms } from "./brand-config"
import { getAuthHeaders } from "./cookies"

/*
 * Returns (#183, #45; API /store/v1/orders/:id/packages/:packageId/return-options
 * and /returns, /store/v1/returns/:id/cancel and /appeal). The backend checks the
 * package is the signed-in shopper's, the window, every item and photo.
 */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
const ORDER_ID = /^order_[A-Za-z0-9]{1,60}$/

type Address = { name: string; address_1: string; address_2: string | null; city: string; province: string; postal_code: string }
export type ReturnOptions = {
  eligible: boolean
  why_not: string | null
  return_until: string | null
  photos_required: boolean
  refund_method: "original" | "upi"
  seller_name: string | null
  items: { id: string; title: string; variant: string | null; thumbnail: string | null; quantity: number; returnable_quantity: number; returnable: boolean; why: "hygiene" | "not_returnable" | "already_returned" | null }[]
  reasons: { code: string; label: string; photos_required: boolean; refund_case?: RefundCase }[]
  /** what comes off the refund in each case, from this order's own rules (#267) */
  refund_terms?: RefundTerms
  min_photos: number
  max_photos: number
  pickup: { delivery: Address | null; saved: (Address & { id: string; label: string | null })[] }
}

export async function getReturnOptions(orderId: string, packageId: string): Promise<ReturnOptions | null | "signed_out" | "error"> {
  const headers = await getAuthHeaders()
  if (!("authorization" in headers)) return "signed_out"
  if (!ORDER_ID.test(orderId) || !ORDER_ID.test(packageId)) return null
  try {
    const { return_options } = await sdk.client.fetch<{ return_options: ReturnOptions }>(`/store/v1/orders/${orderId}/packages/${packageId}/return-options`, { headers, cache: "no-store" })
    return return_options
  } catch (e) {
    const status = (e as { status?: number })?.status
    return status === 401 ? "signed_out" : status === 404 ? null : "error"
  }
}

export type ReturnRequestInput = {
  items: { line_item_id: string; quantity: number; reason: string; note?: string; photo_ids: string[] }[]
  pickup: { type: "delivery" } | { type: "saved"; address_id: string }
  upi_id?: string
}
export type ReturnResult = { ok: true; status: string; label: string } | { ok: false; message: string; signedOut?: boolean }

async function post(path: string, body: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "", ...(await getAuthHeaders()), ...(await forwardedClient()) },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  })
  return { status: res.status, data: (await res.json().catch(() => ({}))) as { message?: string; return?: { status: string; label: string } } }
}

const failure = (status: number, data: { message?: string }, fallback: string): ReturnResult => {
  if (status === 401) return { ok: false, message: "Your session has ended. Please sign in again.", signedOut: true }
  if (status === 404) return { ok: false, message: "We couldn't find this in your account." }
  if (status === 429) return { ok: false, message: "Too many tries. Please wait a while and try again." }
  const m = typeof data.message === "string" ? data.message.replace(/^Invalid request:\s*/i, "") : ""
  return { ok: false, message: status === 400 && m && m.length < 300 && !/field '|expected/i.test(m) ? m : fallback }
}

export async function requestReturn(orderId: string, packageId: string, input: ReturnRequestInput): Promise<ReturnResult> {
  if (!ORDER_ID.test(orderId) || !ORDER_ID.test(packageId)) return { ok: false, message: "We couldn't find this in your account." }
  try {
    const r = await post(`/store/v1/orders/${orderId}/packages/${packageId}/returns`, input)
    if (r.status === 200 && r.data.return) return { ok: true, status: r.data.return.status, label: r.data.return.label }
    return failure(r.status, r.data, "We couldn't send your return. Please try again.")
  } catch {
    return { ok: false, message: "We couldn't send your return. Check your connection and try again." }
  }
}

export async function cancelReturn(returnId: string): Promise<ReturnResult> {
  if (!/^rreq_[A-Za-z0-9]{1,60}$/.test(returnId)) return { ok: false, message: "We couldn't find this in your account." }
  try {
    const r = await post(`/store/v1/returns/${returnId}/cancel`, {})
    if (r.status === 200) return { ok: true, status: "cancelled", label: "Return cancelled" }
    return failure(r.status, r.data, "We couldn't cancel the return. Please try again.")
  } catch {
    return { ok: false, message: "We couldn't cancel the return. Check your connection and try again." }
  }
}

/** Asks our team, once, to look again at a rejected return (#127). */
export async function appealReturn(returnId: string, note: string): Promise<ReturnResult> {
  if (!/^rreq_[A-Za-z0-9]{1,60}$/.test(returnId)) return { ok: false, message: "We couldn't find this in your account." }
  const text = String(note ?? "").trim()
  if (text.length < 10) return { ok: false, message: "Tell us why, in at least a few words." }
  try {
    const r = await post(`/store/v1/returns/${returnId}/appeal`, { note: text.slice(0, 500) })
    if (r.status === 200) return { ok: true, status: "team_review", label: "We're reviewing your return" }
    return failure(r.status, r.data, "We couldn't send this. Please try again.")
  } catch {
    return { ok: false, message: "We couldn't send this. Check your connection and try again." }
  }
}
