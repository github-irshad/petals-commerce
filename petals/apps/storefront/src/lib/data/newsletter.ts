"use server"

import { forwardedClient } from "@lib/forwarded-client"

/*
 * Weekly picks newsletter (board #94): sign-up, confirm and unsubscribe,
 * through POST /store/v1/newsletter*. Confirming and unsubscribing need a
 * click on our page (not just opening the emailed link), so mail scanners
 * that open links can't do it for the shopper.
 */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
const KEY = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? ""
const TOKEN = /^[A-Za-z0-9_-]{32,64}$/

async function post(path: string, body: object, extra: Record<string, string> = {}) {
  return fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-publishable-api-key": KEY, ...(await forwardedClient()), ...extra },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  })
}

export type NewsletterResult = { ok: boolean; message?: string }

export async function subscribeNewsletter(email: string, turnstileToken: string): Promise<NewsletterResult> {
  const e = email.trim().slice(0, 254)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return { ok: false, message: "Enter an email like name@example.com." }
  try {
    const res = await post("/store/v1/newsletter", { email: e }, turnstileToken ? { "x-turnstile-token": turnstileToken.slice(0, 2048) } : {})
    if (res.status === 202) return { ok: true }
    if (res.status === 429) return { ok: false, message: "Too many tries. Please wait a while and try again." }
    const data = (await res.json().catch(() => null)) as { message?: string } | null
    return { ok: false, message: res.status === 400 && data?.message && !/^Invalid request/i.test(data.message) ? data.message : "We couldn't sign you up. Please check the email and try again." }
  } catch {
    return { ok: false, message: "We couldn't reach the shop. Check your connection and try again." }
  }
}

export async function confirmNewsletter(token: string): Promise<"confirmed" | "invalid" | "error"> {
  if (!TOKEN.test(token)) return "invalid"
  try {
    const res = await post("/store/v1/newsletter/confirm", { token })
    if (!res.ok) return "error"
    return ((await res.json()) as { confirmed: boolean }).confirmed ? "confirmed" : "invalid"
  } catch {
    return "error"
  }
}

export async function unsubscribeNewsletter(token: string): Promise<"done" | "invalid" | "error"> {
  if (!TOKEN.test(token)) return "invalid"
  try {
    const res = await post("/store/v1/newsletter/unsubscribe", { token })
    if (!res.ok) return "error"
    return ((await res.json()) as { unsubscribed: boolean }).unsubscribed ? "done" : "invalid"
  } catch {
    return "error"
  }
}
