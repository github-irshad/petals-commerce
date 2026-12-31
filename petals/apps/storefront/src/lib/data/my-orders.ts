"use server"

import { sdk } from "@lib/config"
import { getAuthHeaders } from "./cookies"
import type { SellerDetails } from "./shop"

/*
 * The shopper's orders (#181, #182; API GET /store/v1/orders[/:id]): one
 * per checkout (SBM-1001), package by package. Signed-in shopper only; the
 * backend checks every order belongs to them.
 */

export type OrderTab = "all" | "in_progress" | "delivered" | "returns"
// Keep in step with PAGE in the orders page.
const ORDER_PAGE_SIZE = 20

export type PackageStatus =
  | "placed"
  | "accepted"
  | "packed"
  | "shipped"
  | "delivered"
  | "return_requested"
  | "returned"
  | "cancelled"
  // Courier steps (#91)
  | "out_for_delivery"
  | "delivery_failed"
  | "rto"
  | "rto_delivered"
  | "lost_or_damaged"

/** Cancellation and refund state of a package (#44). */
export type PackageCancel = {
  option: "instant" | "request" | "requested" | "none"
  status: "requested" | "cancelled" | "rejected" | null
  reason: string | null
  note: string | null
  refund: { status: "pending" | "processing" | "refunded" | "failed" | "pending_payout"; label: string; amount: number; method: "original" | "upi"; upi_last4: string | null } | null
  /** a paid package that never arrived (#268) */
  undelivered_refund?: { label: string; amount: number; breakdown: RefundBreakdown | null } | null
}
/** How a refund was worked out (#267): what was paid back, and what came off. */
export type RefundBreakdown = { items: number; delivery: number; return_courier: number; gateway: number }
/** A package's return (#45) and whether one can start. */
export type PackageReturn = {
  id: string
  status: string
  label: string
  note: string | null
  /** `note` is the seller's reason and our team is checking it (#127) */
  seller_rejected?: boolean
  can_appeal?: boolean
  can_cancel: boolean
  refund_method: "original" | "upi"
  upi_last4: string | null
  items: { line_item_id: string; quantity: number; reason: string }[]
  refund: { status: string; amount: number; method: string; refunded_at: string | null; breakdown?: RefundBreakdown | null } | null
}
export type ReturnOption = { can_return: boolean; return_until: string | null }
export type GroupStatus = "placed" | "in_progress" | "completed" | "cancelled" | "partially_cancelled"

export type OrderCard = {
  id: string
  status?: GroupStatus
  status_label?: string
  number: string
  placed_at: string | null
  item_count: number
  total: number
  currency_code: string
  packages: {
    order_id: string
    seller_name: string | null
    status: PackageStatus
    label: string
    arrives_to: string | null
    delivered_at: string | null
    return_until: string | null
    cancel?: PackageCancel | null
    return?: PackageReturn | null
    return_option?: ReturnOption
    items: { title: string; quantity: number; thumbnail: string | null }[]
  }[]
}

export type OrdersPage = { orders: OrderCard[]; count: number; counts: Record<OrderTab, number> }

export async function listMyOrders(tab: OrderTab, page: number): Promise<OrdersPage | "signed_out" | "error"> {
  const headers = await getAuthHeaders()
  if (!("authorization" in headers)) return "signed_out"
  try {
    return await sdk.client.fetch<OrdersPage>("/store/v1/orders", {
      query: { tab, limit: ORDER_PAGE_SIZE, offset: Math.max(0, page - 1) * ORDER_PAGE_SIZE },
      headers,
      cache: "no-store",
    })
  } catch (e) {
    return (e as { status?: number })?.status === 401 ? "signed_out" : "error"
  }
}

export type OrderStep = { key: string; label: string; at: string | null; done: boolean }
export type OrderDetail = {
  id: string
  status?: GroupStatus
  status_label?: string
  number: string
  placed_at: string | null
  payment: { method: "cod" | "online"; items: number; delivery: number; cod_fee: number; refusal_charges?: { order_number: string; amount: number }[]; discount: number; total: number; currency_code: string }
  address: { name: string; address_1: string; address_2: string | null; city: string; province: string; postal_code: string } | null
  packages: {
    order_id: string
    seller_name: string | null
    seller_city: string | null
    seller_details?: SellerDetails | null
    status: PackageStatus
    label: string
    arrives_from: string | null
    arrives_to: string | null
    tracking: { number: string; url: string | null; courier?: string | null } | null
    /** The package's GST invoice once it ships (#90). */
    invoice?: { number: string; date: string } | null
    steps: OrderStep[]
    /** The courier cost of refusing this cash on delivery package (#271). */
    refusal_charge?: { amount: number; status: "owed" | "paid" | "waived" } | null
    return_window_days: number
    return_until: string | null
    cancel?: PackageCancel | null
    return?: PackageReturn | null
    return_option?: ReturnOption
    items: { id: string; title: string; variant: string | null; quantity: number; thumbnail: string | null; returnable: boolean; not_returnable_reason?: "hygiene" | "not_returnable" | null }[]
  }[]
}

/** One order for its owner (#182): null when it isn't this shopper's (or doesn't exist). */
export async function getMyOrder(id: string): Promise<OrderDetail | null | "signed_out" | "error"> {
  const headers = await getAuthHeaders()
  if (!("authorization" in headers)) return "signed_out"
  if (!/^order_[A-Za-z0-9]{1,60}$/.test(id)) return null
  try {
    const { order } = await sdk.client.fetch<{ order: OrderDetail }>(`/store/v1/orders/${id}`, { headers, cache: "no-store" })
    return order
  } catch (e) {
    const status = (e as { status?: number })?.status
    return status === 401 ? "signed_out" : status === 404 ? null : "error"
  }
}
