import "server-only"
import { backend, getSellerToken } from "./session"

/** Shape of GET /seller/v1/orders (docs/api/openapi.json, #113). */
export const ORDER_TABS = ["new", "to_pack", "ready_to_ship", "shipped", "returns", "cancelled"] as const
export type OrderTab = (typeof ORDER_TABS)[number]
export type SellerOrder = {
  order_id: string
  number: string
  placed_at: string | null
  status: string
  label: string
  accept_by: string | null
  dispatch_by: string | null
  late: boolean
  shipped_at: string | null
  customer: { first_name: string | null; city: string | null; postal_code: string | null }
  cod: boolean
  total: number
  currency_code: string
  items: { id: string; title: string; variant: string | null; sku: string | null; quantity: number; thumbnail: string | null }[]
  cancellation: { by: "shopper" | "admin" | "seller" | "system"; reason: string } | null
  can_accept: boolean
  can_decline: boolean
}
export type SellerOrderPage = { orders: SellerOrder[]; count: number; counts: Record<OrderTab, number>; limit: number; offset: number }

export const ORDERS_PAGE_SIZE = 20

export async function getSellerOrders(tab: OrderTab, page: number): Promise<{ state: "ok"; data: SellerOrderPage } | { state: "expired" } | { state: "error"; message: string }> {
  const token = await getSellerToken()
  if (!token) return { state: "expired" }
  const qs = new URLSearchParams({ tab, limit: String(ORDERS_PAGE_SIZE), offset: String((page - 1) * ORDERS_PAGE_SIZE) })
  const res = await backend<SellerOrderPage>(`/seller/v1/orders?${qs}`, { token })
  if (res.ok) return { state: "ok", data: res.data }
  return res.status === 401 ? { state: "expired" } : { state: "error", message: res.message }
}

/** "Today, 10:12 am" or "Mon, 28 Dec, 10:12 am", in India time. */
export function whenIn(iso: string | null, now = new Date()): string {
  if (!iso) return ""
  const zone = { timeZone: "Asia/Kolkata" } as const
  const day = (d: Date) => d.toLocaleDateString("en-CA", zone)
  const d = new Date(iso)
  const time = d.toLocaleTimeString("en-IN", { ...zone, hour: "numeric", minute: "2-digit", hour12: true })
  if (day(d) === day(now)) return `Today, ${time}`
  if (day(d) === day(new Date(now.getTime() + 86_400_000))) return `Tomorrow, ${time}`
  return `${d.toLocaleDateString("en-IN", { ...zone, weekday: "short", day: "numeric", month: "short" })}, ${time}`
}
