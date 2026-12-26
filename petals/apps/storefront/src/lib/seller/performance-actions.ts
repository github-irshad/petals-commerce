"use server"

import { str } from "./clean"
import { backend, getSellerToken } from "./session"
import type { ActionResult } from "./types"

/** Asks our team to look at a step again, once per step (#129). */
export async function sendAppeal(input: { action_id: string; text: string }): Promise<ActionResult> {
  const text = str(input.text, 2000)
  if (text.length < 20) return { ok: false, errors: { appeal_text: "Tell us what went wrong and what you'll change." } }
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true }
  const res = await backend("/seller/v1/performance/appeal", { token, body: { action_id: str(input.action_id, 60), text } })
  return res.ok ? { ok: true } : { ok: false, sessionExpired: res.status === 401, message: res.message }
}
