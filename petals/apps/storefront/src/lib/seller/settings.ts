import "server-only"
import { backend, getSellerToken } from "./session"
import type { SellerDetails } from "@lib/data/shop"
import type { Address } from "./types"

/** Shape of GET /seller/v1/settings/account (docs/api/openapi.json, #131). */
export type SellerChange = {
  id: string
  kind: "bank" | "business" | "close"
  status: "pending" | "approved" | "rejected" | "cancelled"
  details: Record<string, string | null>
  requested_at: string
  decided_at: string | null
  decision_note: string | null
}
export type AccountSettings = {
  can_edit: boolean
  business: { legal_name: string | null; display_name: string; business_type: string | null; gstin_last4: string | null; pan_last4: string | null; city: string | null; state: string | null }
  // Exactly what shoppers see on product and order pages (#281)
  public_details: SellerDetails & { name: string }
  pickup_address: Address | null
  bank: { account_holder: string; account_last4: string; ifsc: string } | null
  payouts: { on_hold: boolean; held_until: string | null }
  changes: SellerChange[]
  closing_blockers: { kind: string; count: number; text: string }[]
  login: { name: string | null; email: string | null; phone: string | null; role: string }
}
export type NotificationSettings = { channels: string[]; available: string[] }

export type Loaded<T> = { state: "ok"; data: T } | { state: "expired" } | { state: "error"; message: string }

export async function load<T, R>(path: string, pick: (r: R) => T): Promise<Loaded<T>> {
  const token = await getSellerToken()
  if (!token) return { state: "expired" }
  const res = await backend<R>(path, { token })
  if (res.ok) return { state: "ok", data: pick(res.data) }
  return res.status === 401 ? { state: "expired" } : { state: "error", message: res.message }
}

export const getAccountSettings = () => load("/seller/v1/settings/account", (r: { account: AccountSettings }) => r.account)
export const getNotificationSettings = () => load("/seller/v1/settings/notifications", (r: { notifications: NotificationSettings }) => r.notifications)
