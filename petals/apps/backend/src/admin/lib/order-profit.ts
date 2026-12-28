import { useQuery } from "@tanstack/react-query"
import { call, PAGE } from "./payouts"

/* What each order earned or cost us (#203), through /admin/v1/order-profit. */

export type ProfitLine = "commission" | "fixed_fee" | "delivery" | "from_shopper" | "from_seller" | "coupons" | "gateway" | "courier_out" | "courier_back" | "packaging" | "recovered" | "adjustments"
export type Profit = { lines: Record<ProfitLine, number>; profit: number; running: number; net: number }
export type ProfitRow = Profit & { id: string; number: string; placed_at: string; sellers: { id: string; name: string | null }[]; packages: number; final: boolean }
export type ProfitList = { orders: ProfitRow[]; count: number; from: string; to: string; totals: Profit & { orders: number; losses: number; not_final: number } }
export type ProfitFilters = { from: string; to: string; seller_id: string; category_id: string; loss: boolean; by: "package" | "checkout" }

export const LINE_LABEL: Record<ProfitLine, string> = {
  commission: "Commission",
  fixed_fee: "Fixed fee",
  delivery: "Delivery charges we keep",
  from_shopper: "Taken off refunds",
  from_seller: "Couriers and charges the seller pays",
  coupons: "Coupons we pay for",
  gateway: "Payment charge",
  courier_out: "Courier to the shopper",
  courier_back: "Courier back to the seller",
  packaging: "Packaging",
  recovered: "Refusal cost paid by the shopper",
  adjustments: "Claims and adjustments",
}

export const useOrderProfit = ({ loss, ...f }: ProfitFilters, offset: number) => {
  const query = new URLSearchParams({ limit: String(PAGE), offset: String(offset), ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), ...(loss ? { loss: "true" } : {}) }).toString()
  return useQuery({ queryKey: ["sbm-order-profit", query], queryFn: () => call<ProfitList>(`/admin/v1/order-profit?${query}`), placeholderData: (previous) => previous })
}
