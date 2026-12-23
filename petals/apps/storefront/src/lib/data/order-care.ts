"use server"

import { forwardedClient } from "@lib/forwarded-client"
import { getAuthHeaders } from "./cookies"

/*
 * Cancel a package (#44; API POST /store/v1/orders/:id/packages/:packageId/cancel).
 * The backend checks the package is the signed-in shopper's and that it can
 * still be cancelled; we only pass the reason on.
 */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
const ORDER_ID = /^order_[A-Za-z0-9]{1,60}$/

export type CareResult = { ok: true; outcome: "cancelled" | "requested" } | { ok: false; message: string; signedOut?: boolean }

export async function cancelPackage(orderId: string, packageId: string, reason: string, note: string): Promise<CareResult> {
  if (!ORDER_ID.test(orderId) || !ORDER_ID.test(packageId)) return { ok: false, message: "This package no longer exists." }
  const headers = await getAuthHeaders()
  if (!("authorization" in headers)) return { ok: false, message: "Your session has ended. Please sign in again.", signedOut: true }
  try {
    const res = await fetch(`${BASE}/store/v1/orders/${orderId}/packages/${packageId}/cancel`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "", ...headers, ...(await forwardedClient()) },
      body: JSON.stringify({ reason, ...(note.trim() ? { note: note.trim().slice(0, 300) } : {}) }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    })
    const data = (await res.json().catch(() => ({}))) as { message?: string; package?: { cancellation?: "cancelled" | "requested" } }
    if (res.ok) return { ok: true, outcome: data.package?.cancellation === "requested" ? "requested" : "cancelled" }
    if (res.status === 401) return { ok: false, message: "Your session has ended. Please sign in again.", signedOut: true }
    if (res.status === 404) return { ok: false, message: "This package no longer exists." }
    if (res.status === 429) return { ok: false, message: "Too many tries. Please wait a minute and try again." }
    // Our own messages (already cancelled, shipped…) are written for shoppers; anything else gets a plain one.
    if (res.status === 400 && data.message && !/^Invalid request/i.test(data.message)) return { ok: false, message: data.message }
    return { ok: false, message: "We couldn't cancel this package. Please try again." }
  } catch {
    return { ok: false, message: "We couldn't send that. Check your connection and try again." }
  }
}
