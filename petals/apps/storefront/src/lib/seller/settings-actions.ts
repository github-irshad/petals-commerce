"use server"

import { revalidateTag } from "next/cache"
import { cleanAddress, cleanBank, str, type AddressInput, type BankInput } from "./clean"
import { GSTIN, passwordProblem, upperNoSpace } from "./rules"
import { backend, getSellerToken, setSellerToken } from "./session"
import type { ActionResult } from "./types"

/*
 * Seller settings (#131). Checked here for field messages; the backend
 * checks everything again, asks for the password where money or the account
 * itself is at stake, and decides who may change what.
 */

async function send(path: string, body: unknown, passwordField?: string): Promise<ActionResult> {
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true }
  const res = await backend<{ token?: string }>(`/seller/v1/settings/${path}`, { token, body })
  if (res.ok) {
    // A new password ends every session; this browser goes on with the new token.
    if (path === "password" && res.data.token) await setSellerToken(res.data.token)
    return { ok: true }
  }
  if (passwordField && /^That password isn't right/.test(res.message)) return { ok: false, errors: { [passwordField]: res.message } }
  return { ok: false, sessionExpired: res.status === 401, message: res.message }
}
const raw = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : "")
const failed = (errors: Record<string, string>): ActionResult | null => (Object.keys(errors).length ? { ok: false, errors } : null)

export async function changeBusiness(input: { legal_name: string; display_name: string; city: string; gstin: string }): Promise<ActionResult> {
  const gstin = upperNoSpace(str(input.gstin, 30))
  const v = { legal_name: str(input.legal_name, 200), display_name: str(input.display_name, 120), city: str(input.city, 80), ...(gstin ? { gstin } : {}) }
  const errors: Record<string, string> = {}
  if (!v.legal_name) errors.legal_name = "Enter the legal name on your GST registration."
  if (!v.display_name) errors.display_name = "Enter the name to show on invoices."
  if (!v.city) errors.city = "Enter your city."
  if (gstin && !GSTIN.test(gstin)) errors.gstin = "Enter your 15-character GSTIN, e.g. 32ABCDE1234F1Z5."
  return failed(errors) ?? send("business", v)
}

export async function changeBank(input: BankInput & { current_password: string }): Promise<ActionResult> {
  const { v, errors } = cleanBank(input)
  const current_password = raw(input.current_password)
  if (!current_password) errors.current_password = "Enter your password."
  return failed(errors) ?? send("bank", { ...v, current_password }, "current_password")
}

export async function changePickup(input: AddressInput & { current_password: string }): Promise<ActionResult> {
  const errors: Record<string, string> = {}
  const pickup = cleanAddress(input, "pickup_", errors)
  const current_password = raw(input.current_password)
  if (!current_password) errors.current_password = "Enter your password."
  const bad = failed(errors)
  if (bad) return bad
  const result = await send("pickup-address", { pickup, current_password }, "current_password")
  // Product pages show where an item ships from.
  if (result.ok) revalidateTag("products", { expire: 0 })
  return result
}

export async function cancelChange(id: string): Promise<ActionResult> {
  if (!/^schg_[0-9A-Za-z]{1,40}$/.test(id)) return { ok: false, message: "That request wasn't found." }
  return send(`changes/${id}/cancel`, {})
}

export async function saveChannels(channels: string[]): Promise<ActionResult> {
  const known = ["email", "whatsapp", "sms"].filter((c) => Array.isArray(channels) && channels.includes(c))
  if (!known.length) return { ok: false, errors: { channels: "Keep at least one way for us to reach you." } }
  return send("notifications", { channels: known })
}

export async function changePassword(input: { current_password: string; new_password: string; confirm_password: string }): Promise<ActionResult> {
  const current_password = raw(input.current_password)
  const new_password = raw(input.new_password)
  const errors: Record<string, string> = {}
  if (!current_password) errors.current_password = "Enter your current password."
  const problem = passwordProblem(new_password, "")
  if (problem) errors.new_password = problem
  else if (new_password !== raw(input.confirm_password)) errors.confirm_password = "The passwords don't match."
  return failed(errors) ?? send("password", { current_password, new_password }, "current_password")
}

export async function closeAccount(input: { reason: string; current_password: string }): Promise<ActionResult> {
  const current_password = raw(input.current_password)
  if (!current_password) return { ok: false, errors: { current_password: "Enter your password." } }
  const reason = str(input.reason, 500)
  const result = await send("close", { current_password, ...(reason ? { reason } : {}) }, "current_password")
  if (result.ok) revalidateTag("products", { expire: 0 })
  return result
}
