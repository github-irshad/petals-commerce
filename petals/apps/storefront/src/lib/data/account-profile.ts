"use server"

import { revalidateTag } from "next/cache"
import { forwardedClient } from "@lib/forwarded-client"
import { getAuthHeaders, getCacheTag, setAuthToken } from "./cookies"

/* Profile, message preferences and change number (board #162). */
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
  return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> }
}

const message = (status: number, data: Record<string, unknown>, fallback: string) => {
  if (status === 401) return "Your session has ended. Please sign in again."
  if (status === 429) return "Too many tries. Please wait a few minutes and try again."
  const m = typeof data.message === "string" ? data.message : ""
  return m && !/^Invalid request|Invalid input/i.test(m) ? m : fallback
}

const refresh = async () => revalidateTag(await getCacheTag("customers"), { expire: 0 })

export type ProfileResult = { ok: true; resend_in?: number } | { ok: false; message: string }

export type ProfileInput = {
  full_name?: string
  email?: string
  birthday?: string
  sizes?: { top?: string; bottom?: string; shoe?: string }
  message_prefs?: { picks?: boolean; offers?: boolean }
}

/*
 * Message choices (#92; API /store/v1/account/messages): WhatsApp or SMS
 * first for order updates (always on), and the two opt-ins.
 */
export type MessagePrefs = { channel: "whatsapp" | "sms"; picks: boolean; offers: boolean }

export async function getMessagePrefs(): Promise<MessagePrefs | null> {
  try {
    const res = await fetch(`${BASE}/store/v1/account/messages`, {
      headers: { "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "", ...(await getAuthHeaders()), ...(await forwardedClient()) },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return null
    const p = ((await res.json()) as { message_preferences: { order_updates: { channel: "whatsapp" | "sms" }; picks: { on: boolean }; offers: { on: boolean } } }).message_preferences
    return { channel: p.order_updates.channel, picks: p.picks.on, offers: p.offers.on }
  } catch {
    return null
  }
}

export async function saveMessagePrefs(input: { order_updates_channel?: "whatsapp" | "sms"; picks?: boolean; offers?: boolean }): Promise<ProfileResult> {
  try {
    const body = {
      ...(input.order_updates_channel === "whatsapp" || input.order_updates_channel === "sms" ? { order_updates_channel: input.order_updates_channel } : {}),
      ...(typeof input.picks === "boolean" ? { picks: input.picks } : {}),
      ...(typeof input.offers === "boolean" ? { offers: input.offers } : {}),
    }
    const r = await post("/store/v1/account/messages", body)
    if (r.status !== 200) return { ok: false, message: message(r.status, r.data, "We couldn't save that. Please try again.") }
    return { ok: true }
  } catch {
    return { ok: false, message: "We couldn't save that. Check your connection and try again." }
  }
}

export async function saveProfile(input: ProfileInput): Promise<ProfileResult> {
  try {
    const r = await post("/store/v1/account/profile", input)
    if (r.status !== 200) return { ok: false, message: message(r.status, r.data, "Please check the details and try again.") }
    await refresh()
    return { ok: true }
  } catch {
    return { ok: false, message: "We couldn't save your changes. Check your connection and try again." }
  }
}

export async function sendCurrentNumberCode(): Promise<ProfileResult> {
  try {
    const r = await post("/store/v1/account/phone/current-code", {})
    if (r.status === 202) return { ok: true, resend_in: Number(r.data.resend_in) || 30 }
    return { ok: false, message: message(r.status, r.data, "We couldn't send the code. Please try again.") }
  } catch {
    return { ok: false, message: "We couldn't send the code. Check your connection and try again." }
  }
}

export async function sendNewNumberCode(phone: string): Promise<ProfileResult> {
  try {
    const r = await post("/store/v1/account/phone/code", { phone: phone.slice(0, 20) })
    if (r.status === 202) return { ok: true, resend_in: Number(r.data.resend_in) || 30 }
    return { ok: false, message: message(r.status, r.data, "Enter a 10-digit Indian mobile number.") }
  } catch {
    return { ok: false, message: "We couldn't send the code. Check your connection and try again." }
  }
}

export async function confirmNewNumber(phone: string, code: string, currentCode: string): Promise<ProfileResult> {
  try {
    const r = await post("/store/v1/account/phone", { phone: phone.slice(0, 20), code: code.slice(0, 6), current_code: currentCode.slice(0, 6) })
    if (r.status !== 200 || typeof r.data.token !== "string") return { ok: false, message: message(r.status, r.data, "That code isn't right. Check the SMS and try again.") }
    // Other devices were signed out; this one carries on with a fresh session.
    await setAuthToken(r.data.token)
    await refresh()
    return { ok: true }
  } catch {
    return { ok: false, message: "We couldn't change your number. Check your connection and try again." }
  }
}

/** Email a code to confirm this address (#34). */
export async function sendEmailCode(email: string): Promise<ProfileResult> {
  try {
    const r = await post("/store/v1/account/email/code", { email: email.trim().slice(0, 254) })
    if (r.status === 202) {
      await refresh()
      return { ok: true }
    }
    return { ok: false, message: message(r.status, r.data, "Enter a valid email address.") }
  } catch {
    return { ok: false, message: "We couldn't send the code. Check your connection and try again." }
  }
}

/** Confirm the email the last code went to (#34). */
export async function confirmEmailCode(code: string): Promise<ProfileResult> {
  try {
    const r = await post("/store/v1/account/email", { code: code.slice(0, 6) })
    if (r.status !== 200) return { ok: false, message: message(r.status, r.data, "That code isn't right. Check the email and try again.") }
    await refresh()
    return { ok: true }
  } catch {
    return { ok: false, message: "We couldn't confirm your email. Check your connection and try again." }
  }
}
