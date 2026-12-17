"use server"

import { revalidateTag } from "next/cache"
import { forwardedClient } from "@lib/forwarded-client"
import { getAuthHeaders, getCacheTag, removeAuthToken, removeCartId } from "./cookies"

/*
 * Delete my account (board #39, DPDP). The shopper confirms with a fresh
 * code sent to their own number; the account is erased at once and the
 * session cookies are cleared here.
 */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"

async function post(path: string, body: object) {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "",
      ...(await getAuthHeaders()),
      ...(await forwardedClient()),
    },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  return { status: res.status, data }
}

const message = (status: number, data: Record<string, unknown>, fallback: string) => {
  if (status === 401) return "Your session has ended. Please sign in again."
  if (status === 429) return "Too many tries. Please wait a few minutes and try again."
  const m = typeof data.message === "string" ? data.message : ""
  return m && !/^Invalid request|Invalid input/i.test(m) ? m : fallback
}

export type AccountResult = { ok: true; resend_in?: number } | { ok: false; message: string }

export async function sendDeleteCode(): Promise<AccountResult> {
  try {
    const r = await post("/store/v1/account/delete/code", {})
    if (r.status === 202) return { ok: true, resend_in: Number(r.data.resend_in) || 30 }
    return { ok: false, message: message(r.status, r.data, "We couldn't send the code. Please try again.") }
  } catch {
    return { ok: false, message: "We couldn't send the code. Check your connection and try again." }
  }
}

export async function deleteMyAccount(code: string): Promise<AccountResult> {
  if (!/^\d{6}$/.test(code)) return { ok: false, message: "Enter the 6-digit code." }
  try {
    const r = await post("/store/v1/account/delete", { code })
    if (r.status !== 200) return { ok: false, message: message(r.status, r.data, "We couldn't delete your account. Please try again.") }
  } catch {
    return { ok: false, message: "We couldn't delete your account. Check your connection and try again." }
  }
  // Signed out on this device; the bag belonged to the deleted account.
  await removeAuthToken()
  await removeCartId()
  revalidateTag(await getCacheTag("customers"), { expire: 0 })
  revalidateTag(await getCacheTag("carts"), { expire: 0 })
  return { ok: true }
}
