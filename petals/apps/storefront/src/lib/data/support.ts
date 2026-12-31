"use server"

import { forwardedClient } from "@lib/forwarded-client"
import { getAuthHeaders } from "./cookies"
import { getMyOrder } from "./my-orders"

/*
 * Grievances (#47; API POST /store/v1/grievances). Signed in or not; an
 * order can be linked only by its signed-in owner (the backend checks it).
 */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"

export type GrievanceInput = { name: string; email: string; phone: string; order_id: string; description: string }
/** The complaint as recorded, for the person who filed it (EC-283). */
export type GrievanceCopy = { filed_at: string; name: string; email: string; phone: string | null; order_number: string | null; description: string }
export type FiledGrievance = { id?: string; reference: string; acknowledge_by: string; resolve_by: string; copy: GrievanceCopy }
export type GrievanceResult =
  | ({ ok: true } & FiledGrievance)
  | { ok: false; message: string; field?: keyof GrievanceInput; sessionExpired?: boolean }

const FIELD_OF: [RegExp, keyof GrievanceInput][] = [
  [/name/i, "name"],
  [/email/i, "email"],
  [/mobile/i, "phone"],
  [/order/i, "order_id"],
  [/characters/i, "description"],
]

export type OrderParts = { packages: { order_id: string; label: string; items: { id: string; title: string }[] }[] }

/**
 * Report a problem (#185): the packages and items of one of the signed-in
 * shopper's orders, for the "which item?" picker. Someone else's order is
 * null (the backend's order detail is owner-only).
 */
export async function orderParts(id: string): Promise<OrderParts | null | "signed_out" | "error"> {
  const order = await getMyOrder(id)
  if (!order || typeof order === "string") return order
  const n = order.packages.length
  return {
    packages: order.packages.map((p, i) => ({
      order_id: p.order_id,
      label: `${n > 1 ? `Package ${i + 1} · ` : ""}${p.seller_name ?? "Verified seller"}`,
      items: p.items.map((it) => ({ id: it.id, title: [it.title, it.variant].filter(Boolean).join(", ") })),
    })),
  }
}

export async function sendGrievance(input: GrievanceInput, turnstileToken: string): Promise<GrievanceResult> {
  const body = {
    name: input.name.trim().slice(0, 120),
    email: input.email.trim().slice(0, 254),
    ...(input.phone.trim() ? { phone: input.phone.trim().slice(0, 20) } : {}),
    ...(/^order_[A-Za-z0-9]{1,60}$/.test(input.order_id) ? { order_id: input.order_id } : {}),
    description: input.description.trim().slice(0, 2000),
  }
  try {
    const res = await fetch(`${BASE}/store/v1/grievances`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "",
        ...(await getAuthHeaders()),
        ...(await forwardedClient()),
        ...(turnstileToken ? { "x-turnstile-token": turnstileToken.slice(0, 2048) } : {}),
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    })
    const data = (await res.json().catch(() => null)) as { grievance?: FiledGrievance; message?: string } | null
    if (res.status === 201 && data?.grievance) return { ok: true, ...data.grievance }
    if (res.status === 401) return { ok: false, sessionExpired: true, message: "You've been signed out. Sign in again to link an order, or send it without one." }
    if (res.status === 429) return { ok: false, message: "Too many complaints from here today. Please wait a while, or email our grievance officer." }
    if (res.status === 404) return { ok: false, field: "order_id", message: "We couldn't find that order in your account." }
    const msg = String(data?.message ?? "")
    if (res.status === 400 && /security check/i.test(msg)) return { ok: false, message: msg }
    if (res.status === 400) {
      const field = FIELD_OF.find(([re]) => re.test(msg))?.[1]
      return { ok: false, field, message: field ? msg.replace(/^Invalid request:\s*/i, "") : "Some details aren't right. Please check the form and try again." }
    }
    return { ok: false, message: "We couldn't send your complaint. Please try again." }
  } catch {
    return { ok: false, message: "We couldn't reach the shop. Check your connection and try again." }
  }
}
