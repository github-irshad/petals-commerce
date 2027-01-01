"use server"

import { readPackage, type PackageText } from "./package-size"
import { backend, getSellerToken } from "./session"
import type { ActionResult } from "./types"

/* Order queue actions (#113). The backend checks ownership, the status and the reason again. */
export type OrderActionResult = { ok: boolean; message?: string; sessionExpired?: boolean }

const ORDER_ID = /^order_[A-Za-z0-9]{1,60}$/

async function send(orderId: string, move: "accept" | "decline" | "pack" | "ship" | "courier", body: Record<string, string | number>, timeoutMs?: number): Promise<OrderActionResult> {
  if (!ORDER_ID.test(orderId)) return { ok: false, message: "This order couldn't be found." }
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }
  const res = await backend(`/seller/v1/orders/${orderId}/${move}`, { token, body, timeoutMs })
  return res.ok ? { ok: true } : { ok: false, sessionExpired: res.status === 401, message: res.message }
}

export async function acceptOrder(orderId: string): Promise<OrderActionResult> {
  return send(orderId, "accept", {})
}

export async function declineOrder(orderId: string, reason: string, note: string): Promise<OrderActionResult> {
  const text = String(note ?? "").trim().slice(0, 300)
  if (!reason) return { ok: false, message: "Choose a reason." }
  if (reason === "other" && !text) return { ok: false, message: "Tell us a little more." }
  return send(orderId, "decline", { reason: String(reason), ...(text ? { note: text } : {}) })
}

/** The box is closed: its size, weight and who ships it (#115). Sending it again corrects it. */
export async function packOrder(orderId: string, box: PackageText, method: "platform" | "self_ship"): Promise<ActionResult> {
  const { values, errors } = readPackage(box, true)
  if (Object.keys(errors).length) return { ok: false, errors }
  return send(orderId, "pack", { ...values, method: method === "self_ship" ? "self_ship" : "platform" })
}

/** One courier of ours that takes the packed box (EC-309). `price` in ₹. */
export type CourierOption = { provider: string; id: string; name: string; price: number; delivery_days: number | null; rating: number | null; by: "road" | "air" | null }

/** Asks the couriers for their prices. Nothing is booked. */
export async function listCouriers(orderId: string): Promise<OrderActionResult & { couriers?: CourierOption[] }> {
  if (!ORDER_ID.test(orderId)) return { ok: false, message: "This order couldn't be found." }
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }
  const res = await backend<{ couriers: CourierOption[] }>(`/seller/v1/orders/${orderId}/couriers`, { token })
  return res.ok ? { ok: true, couriers: res.data.couriers } : { ok: false, sessionExpired: res.status === 401, message: res.message }
}

/** Books the chosen courier and its pickup. Again after a failure is safe: it never books twice. */
export async function bookCourier(orderId: string, courier: { provider: string; id: string }): Promise<ActionResult> {
  return send(orderId, "courier", { provider: String(courier.provider), courier_id: String(courier.id) }, 60_000)
}

/** Handed to the seller's own courier. The tracking number is required; the link isn't. */
export async function shipOrder(orderId: string, input: { courier_name: string; awb: string; tracking_url: string }): Promise<ActionResult> {
  const courier_name = String(input.courier_name ?? "").trim()
  const awb = String(input.awb ?? "").replace(/\s+/g, "").toUpperCase()
  const tracking_url = String(input.tracking_url ?? "").trim()
  const errors: Record<string, string> = {}
  if (courier_name.length < 2 || courier_name.length > 60 || /[<>]/.test(courier_name)) errors.courier_name = "Enter the courier's name."
  if (!/^[A-Z0-9-]{4,40}$/.test(awb)) errors.awb = "Enter the tracking number from the courier's receipt: letters, numbers and dashes."
  if (tracking_url && !/^https:\/\/\S{3,490}$/i.test(tracking_url)) errors.tracking_url = "Paste the full link, starting with https://."
  if (Object.keys(errors).length) return { ok: false, errors }
  return send(orderId, "ship", { courier_name, awb, ...(tracking_url ? { tracking_url } : {}) })
}
