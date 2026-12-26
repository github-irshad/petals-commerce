import "server-only"
import { randomUUID } from "node:crypto"
import { cookies } from "next/headers"
import { forwardedClient } from "@lib/forwarded-client"
import type { AgreementView, Onboarding } from "./types"

/**
 * Seller Centre session: the seller's Medusa token lives in its own
 * HTTP-only cookie (never localStorage, never readable by page scripts),
 * separate from the shopper's. Every Seller Centre call goes from the
 * Next.js server to the backend with it as a Bearer token.
 */
const COOKIE = "_sbm_seller_jwt"
/** A random id for this browser, so our team can spot a suspended seller signing up again (#130). Nothing about the device itself. */
const DEVICE_COOKIE = "_sbm_seller_device"
const DEVICE_ID = /^[0-9a-f-]{36}$/
const BACKEND = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
const TIMEOUT_MS = 15_000

export async function getSellerToken() {
  return (await cookies()).get(COOKIE)?.value ?? null
}

export async function setSellerToken(token: string) {
  ;(await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    // Seller Centre is never entered from another site, so strict is fine
    // and blocks cross-site form posts.
    sameSite: "strict",
    path: "/",
    maxAge: 60 * 60 * 24,
  })
}

/** Set when someone signs up or in to Seller Centre (server actions only); kept after signing out. */
export async function ensureSellerDevice() {
  const jar = await cookies()
  if (DEVICE_ID.test(jar.get(DEVICE_COOKIE)?.value ?? "")) return
  jar.set(DEVICE_COOKIE, randomUUID(), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 60 * 60 * 24 * 365 })
}

export async function clearSellerToken() {
  ;(await cookies()).set(COOKIE, "", { maxAge: -1, path: "/" })
}


export type BackendResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; message: string }

/** Friendly text only: never a stack trace or raw code. Our backend's 4xx messages are written for people. */
function friendly(status: number, body: unknown): string {
  const msg = typeof body === "object" && body && "message" in body ? String((body as { message: unknown }).message) : ""
  if (status === 401) return "Your session has ended. Please sign in again."
  if (status === 403) return "This account can't do that. Ask the account owner."
  if (status === 429) return "Too many tries. Please wait a few minutes and try again."
  if (status >= 500 || !msg) return "Something went wrong on our side. Please try again."
  // Medusa validation messages start like this; the forms show their own field messages instead.
  if (/^Invalid request/i.test(msg)) return "Some details aren't in the right format. Check the highlighted fields."
  return msg
}

export async function backend<T>(
  path: string,
  init: { method?: string; body?: unknown; token?: string | null; headers?: Record<string, string>; form?: FormData; timeoutMs?: number } = {}
): Promise<BackendResult<T>> {
  const headers: Record<string, string> = { ...(init.headers ?? {}), ...(await forwardedClient()) }
  const device = (await cookies()).get(DEVICE_COOKIE)?.value
  if (init.token && device && DEVICE_ID.test(device)) headers["x-sbm-device"] = device
  if (init.token) headers.authorization = `Bearer ${init.token}`
  if (init.body !== undefined) headers["content-type"] = "application/json"
  try {
    const res = await fetch(`${BACKEND}${path}`, {
      method: init.method ?? (init.body !== undefined || init.form ? "POST" : "GET"),
      headers,
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      cache: "no-store",
      signal: AbortSignal.timeout(init.timeoutMs ?? TIMEOUT_MS),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok) return { ok: false, status: res.status, message: friendly(res.status, data) }
    return { ok: true, status: res.status, data: data as T }
  } catch {
    return { ok: false, status: 0, message: "We couldn't reach Seller Centre. Check your connection and try again." }
  }
}

export type OnboardingResult = Awaited<ReturnType<typeof getOnboarding>>

/** The signed-in seller's progress, or why it couldn't be read. */
export async function getOnboarding(): Promise<
  | { state: "ok"; onboarding: Onboarding }
  | { state: "signed-out" }
  | { state: "expired" }
  | { state: "forbidden" }
  | { state: "error"; message: string }
> {
  const token = await getSellerToken()
  if (!token) return { state: "signed-out" }
  const res = await backend<{ onboarding: Onboarding }>("/seller/v1/onboarding", { token })
  if (res.ok) return { state: "ok", onboarding: res.data.onboarding }
  if (res.status === 401) return { state: "expired" }
  if (res.status === 403) return { state: "forbidden" }
  return { state: "error", message: res.message }
}

/** The seller agreement in force and what this seller signed (#103). */
export async function getAgreement(): Promise<AgreementView | null> {
  const token = await getSellerToken()
  if (!token) return null
  const res = await backend<AgreementView>("/seller/v1/agreement", { token })
  return res.ok ? res.data : null
}
