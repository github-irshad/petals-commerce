"use server"

import { backend, getSellerToken } from "./session"

/* Order queue actions (#113). The backend checks ownership, the status and the reason again. */
export type OrderActionResult = { ok: boolean; message?: string; sessionExpired?: boolean }

const ORDER_ID = /^order_[A-Za-z0-9]{1,60}$/

async function send(orderId: string, move: "accept" | "decline", body: Record<string, string>): Promise<OrderActionResult> {
  if (!ORDER_ID.test(orderId)) return { ok: false, message: "This order couldn't be found." }
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }
  const res = await backend(`/seller/v1/orders/${orderId}/${move}`, { token, body })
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
