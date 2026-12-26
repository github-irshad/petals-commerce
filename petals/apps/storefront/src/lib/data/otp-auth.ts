"use server"

import { revalidateTag } from "next/cache"
import { forwardedClient, forwardedDevice } from "@lib/forwarded-client"
import { getCacheTag, setAuthToken } from "./cookies"
import { transferCart } from "./customer"
import { resumePendingWish } from "./wishlist"

/*
 * Shopper sign-in with mobile number + one-time code (board #33). The
 * session token goes into the HTTP-only cookie (never localStorage), and
 * the guest bag moves to the account.
 */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"

async function post(path: string, body: object, extra: Record<string, string> = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "", ...(await forwardedClient()), ...(await forwardedDevice()), ...extra },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  return { status: res.status, data }
}

// Our backend writes its error messages for shoppers; validation noise is replaced.
const message = (status: number, data: Record<string, unknown>, fallback: string) => {
  if (status === 429) return "Too many tries. Please wait a few minutes and try again."
  const m = typeof data.message === "string" ? data.message : ""
  return m && !/^Invalid request|Invalid input/i.test(m) ? m : fallback
}

async function signIn(token: string): Promise<string | null> {
  await setAuthToken(token)
  revalidateTag(await getCacheTag("customers"), { expire: 0 })
  await transferCart().catch(() => undefined)
  // A product a signed-out shopper tried to save (#165): save it and go back to where they were.
  return resumePendingWish().catch(() => null)
}

export type OtpResult = { ok: true; resend_in?: number; next?: "signed_in" | "signup"; ticket?: string; redirect?: string | null } | { ok: false; message: string }

export async function sendSignInCode(phone: string, turnstileToken: string): Promise<OtpResult> {
  try {
    const r = await post("/store/v1/auth/otp/send", { phone: phone.slice(0, 20) }, turnstileToken ? { "x-turnstile-token": turnstileToken.slice(0, 2048) } : {})
    if (r.status === 202) return { ok: true, resend_in: Number(r.data.resend_in) || 30 }
    return { ok: false, message: message(r.status, r.data, "Enter a 10-digit Indian mobile number.") }
  } catch {
    return { ok: false, message: "We couldn't send the code. Check your connection and try again." }
  }
}

export async function verifySignInCode(phone: string, code: string): Promise<OtpResult> {
  try {
    const r = await post("/store/v1/auth/otp/verify", { phone: phone.slice(0, 20), code: code.slice(0, 6) })
    if (r.status !== 200) return { ok: false, message: message(r.status, r.data, "That code isn't right. Check the SMS and try again.") }
    if (typeof r.data.token === "string") {
      return { ok: true, next: "signed_in", redirect: await signIn(r.data.token) }
    }
    return { ok: true, next: "signup", ticket: String(r.data.signup_ticket ?? "") }
  } catch {
    return { ok: false, message: "We couldn't check the code. Check your connection and try again." }
  }
}

export async function finishSignup(input: { ticket: string; full_name: string; email: string; adult: boolean; privacy: boolean; whatsapp_updates: boolean }): Promise<OtpResult> {
  if (input.full_name.trim().length < 2) return { ok: false, message: "Enter your full name." }
  if (!input.adult) return { ok: false, message: "You need to be 18 or older to shop here." }
  if (!input.privacy) return { ok: false, message: "Please agree to the Terms and Privacy policy." }
  const email = input.email.trim()
  try {
    const r = await post("/store/v1/auth/otp/signup", {
      ticket: input.ticket,
      full_name: input.full_name.trim().slice(0, 120),
      ...(email ? { email: email.slice(0, 254) } : {}),
      adult: true,
      privacy_consent: true,
      whatsapp_updates: input.whatsapp_updates,
    })
    if (r.status !== 201 || typeof r.data.token !== "string") return { ok: false, message: message(r.status, r.data, "We couldn't create your account. Please check the details.") }
    return { ok: true, next: "signed_in", redirect: await signIn(r.data.token) }
  } catch {
    return { ok: false, message: "We couldn't create your account. Check your connection and try again." }
  }
}
