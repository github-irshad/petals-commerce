"use server"

import { forwardedClient } from "@lib/forwarded-client"
import { getAuthHeaders } from "./cookies"

/* The devices the shopper is signed in on (board #206). */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"

export type Device = { id: string; device: string; signed_in_at: string; last_seen_at: string; current: boolean }

async function call(path: string, method: "GET" | "POST", timeout = 15_000) {
  return fetch(`${BASE}/store/v1/account/sessions${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "",
      ...(await getAuthHeaders()),
      ...(await forwardedClient()),
    },
    ...(method === "POST" ? { body: "{}" } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(timeout),
  })
}

/** Null when the list couldn't be loaded. */
export async function getDevices(): Promise<Device[] | null> {
  try {
    const res = await call("", "GET")
    return res.ok ? ((await res.json()) as { sessions: Device[] }).sessions : null
  } catch {
    return null
  }
}

export async function signOutDevice(id: string): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!/^shs_[A-Za-z0-9]{1,60}$/.test(id)) return { ok: false, message: "That device is already signed out." }
  try {
    const res = await call(`/${id}/end`, "POST")
    // Already signed out there: what the shopper wanted.
    if (res.ok || res.status === 404) return { ok: true }
    if (res.status === 401) return { ok: false, message: "Your session has ended. Please sign in again." }
    if (res.status === 429) return { ok: false, message: "Too many tries. Please wait a few minutes and try again." }
  } catch {
    // Same message as a failed answer.
  }
  return { ok: false, message: "We couldn't sign that device out. Please try again." }
}

/** Ends this device's session on the server as well, so its token stops working. Best effort: the cookie goes either way. */
export async function endThisSession(): Promise<void> {
  await call("/current/end", "POST", 5_000).catch(() => undefined)
}
