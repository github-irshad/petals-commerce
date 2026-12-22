"use server"

import { sdk } from "@lib/config"
import { getAuthHeaders } from "./cookies"

/*
 * The shopper's orders (#181, #182; API GET /store/v1/orders[/:id]): one
 * per checkout (SBM-1001), package by package. Signed-in shopper only; the
 * backend checks every order belongs to them.
 */

export type OrderTab = "all" | "in_progress" | "delivered" | "returns"
// Keep in step with PAGE in the orders page.
const ORDER_PAGE_SIZE = 20

export type PackageStatus = "placed" | "packed" | "shipped" | "delivered" | "return_requested" | "returned" | "cancelled"

export type OrderCard = {
  id: string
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
