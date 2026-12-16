"use server"

import { forwardedClient } from "@lib/forwarded-client"

/** Request a product (board #95): POST /store/v1/product-requests. */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"

export type RequestResult = { ok: boolean; message?: string }

export async function sendProductRequest(input: { query: string; details: string; email: string }, turnstileToken: string): Promise<RequestResult> {
  const query = input.query.trim().slice(0, 120)
  const details = input.details.trim().slice(0, 500)
  const email = input.email.trim().slice(0, 254)
  if (query.length < 2) return { ok: false, message: "Tell us what you're looking for." }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: "Enter an email like name@example.com, or leave it empty." }
  try {
    const res = await fetch(`${BASE}/store/v1/product-requests`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "",
        ...(await forwardedClient()),
        ...(turnstileToken ? { "x-turnstile-token": turnstileToken.slice(0, 2048) } : {}),
      },
      body: JSON.stringify({ query, ...(details ? { details } : {}), ...(email ? { email } : {}) }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    })
    if (res.status === 201) return { ok: true }
    if (res.status === 429) return { ok: false, message: "Too many requests. Please wait a while and try again." }
    const data = (await res.json().catch(() => null)) as { message?: string } | null
    if (res.status === 400 && data?.message && /plain text|security check/i.test(data.message)) return { ok: false, message: data.message }
    return { ok: false, message: "We couldn't send your request. Please check it and try again." }
  } catch {
    return { ok: false, message: "We couldn't reach the shop. Check your connection and try again." }
  }
}
