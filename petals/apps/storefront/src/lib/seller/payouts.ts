import "server-only"
import { backend, getSellerToken } from "./session"

/** Shape of GET /seller/v1/payouts (docs/api/openapi.json, #121). Amounts in ₹. */
export type PayoutHold = "bank_check" | "no_bank" | "suspended"
export type Payout = {
  id: string
  /** YYYY-MM-DD in India. */
  day: string
  orders: number
  sales: number
  fees: number
  /** TCS, couriers, other charges and adjustments. */
  other: number
  amount: number
  status: "scheduled" | "processing" | "paid" | "failed"
  reference: string | null
  bank_last4: string
}
export type SellerPayouts = {
  next: { day: string; amount: number; orders: number } | null
  balance: number
  on_hold: { amount: number; orders: number; more: boolean }
  hold: PayoutHold | null
  bank_last4: string | null
  payouts: Payout[]
  count: number
  limit: number
  offset: number
}

export const PAYOUTS_PER_PAGE = 20

export async function getPayouts(page: number): Promise<{ state: "ok"; data: SellerPayouts } | { state: "expired" } | { state: "error"; message: string }> {
  const token = await getSellerToken()
  if (!token) return { state: "expired" }
  const res = await backend<SellerPayouts>(`/seller/v1/payouts?limit=${PAYOUTS_PER_PAGE}&offset=${(page - 1) * PAYOUTS_PER_PAGE}`, { token })
  if (res.ok) return { state: "ok", data: res.data }
  return res.status === 401 ? { state: "expired" } : { state: "error", message: res.message }
}

/** "Mon, 14 Dec" for a YYYY-MM-DD day. */
export const payoutDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
