"use server"

import { revalidateTag } from "next/cache"
import { forwardedClient } from "@lib/forwarded-client"
import { getAuthHeaders, getCacheTag } from "./cookies"

/* Saved addresses (board #164). The backend checks every field again (Indian addresses only). */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"

async function call(path: string, method: "POST" | "DELETE", body?: object) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "",
      ...(await getAuthHeaders()),
      ...(await forwardedClient()),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  })
  return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> }
}

export type AddressInput = {
  address_name: string
  first_name: string
  last_name: string
  phone: string
  address_1: string
  address_2: string
  city: string
  province: string
  postal_code: string
  is_default_shipping: boolean
}

export type AddressResult = { ok: true } | { ok: false; message: string; field?: string }

const fail = (status: number, data: Record<string, unknown>, fallback: string): AddressResult => {
  if (status === 401) return { ok: false, message: "Your session has ended. Please sign in again." }
  if (status === 404) return { ok: false, message: "That address no longer exists." }
  if (status === 429) return { ok: false, message: "Too many changes. Please wait a few minutes and try again." }
  const m = typeof data.message === "string" && !/^Invalid request/i.test(data.message) ? data.message : fallback
  return { ok: false, message: m, field: typeof data.field === "string" ? data.field : undefined }
}

const refresh = async () => revalidateTag(await getCacheTag("customers"), { expire: 0 })
const safeId = (id: string) => (/^[A-Za-z0-9_]{1,64}$/.test(id) ? id : null)

export async function saveAddress(id: string | null, input: AddressInput): Promise<AddressResult> {
  const body = {
    address_name: input.address_name.trim() || null,
    first_name: input.first_name.trim(),
    last_name: input.last_name.trim() || null,
    phone: input.phone,
    address_1: input.address_1.trim(),
    address_2: input.address_2.trim() || null,
    city: input.city.trim(),
    province: input.province,
    postal_code: input.postal_code.trim(),
    country_code: "in",
    is_default_shipping: input.is_default_shipping,
  }
  try {
    const target = id ? safeId(id) : null
    if (id && !target) return { ok: false, message: "That address no longer exists." }
    const r = await call(target ? `/store/customers/me/addresses/${target}` : "/store/customers/me/addresses", "POST", body)
    if (r.status !== 200) return fail(r.status, r.data, "Please check the address and try again.")
    await refresh()
    return { ok: true }
  } catch {
    return { ok: false, message: "We couldn't save the address. Check your connection and try again." }
  }
}

export async function setDefaultAddress(id: string): Promise<AddressResult> {
  const target = safeId(id)
  if (!target) return { ok: false, message: "That address no longer exists." }
  try {
    const r = await call(`/store/customers/me/addresses/${target}`, "POST", { is_default_shipping: true })
    if (r.status !== 200) return fail(r.status, r.data, "We couldn't change the default address.")
    await refresh()
    return { ok: true }
  } catch {
    return { ok: false, message: "We couldn't change the default address. Check your connection and try again." }
  }
}

export async function removeAddress(id: string): Promise<AddressResult> {
  const target = safeId(id)
  if (!target) return { ok: false, message: "That address no longer exists." }
  try {
    const r = await call(`/store/customers/me/addresses/${target}`, "DELETE")
    if (r.status !== 200) return fail(r.status, r.data, "We couldn't remove the address.")
    await refresh()
    return { ok: true }
  } catch {
    return { ok: false, message: "We couldn't remove the address. Check your connection and try again." }
  }
}
