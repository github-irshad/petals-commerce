"use server"

import { backend, getSellerToken } from "./session"
import type { ActionResult } from "./types"

/** The seller's answer to a return request (#127). The backend checks ownership, the status and the reason again. */
export async function decideReturn(returnId: string, decision: "approve" | "reject", note: string): Promise<ActionResult> {
  if (!/^rreq_[A-Za-z0-9]{1,60}$/.test(returnId)) return { ok: false, message: "This return couldn't be found." }
  const text = String(note ?? "").trim()
  if (decision === "reject") {
    if (text.length < 10) return { ok: false, errors: { note: "Tell the customer why, in at least a few words." } }
    if (text.length > 500) return { ok: false, errors: { note: "Keep the reason under 500 characters." } }
    if (/[<>]/.test(text)) return { ok: false, errors: { note: "Use plain text: no < or > characters." } }
  }
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }
  const res = await backend(`/seller/v1/returns/${returnId}/decision`, { token, body: decision === "reject" ? { decision: "reject", note: text } : { decision: "approve" } })
  return res.ok ? { ok: true } : { ok: false, sessionExpired: res.status === 401, message: res.message }
}
