import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/** Money rules (#266, #267), via /admin/v1/money-rules. The server checks every rule in full (src/lib/money-rules.ts). */
export type DiscountRules = { platform_share_percent: number; max_percent: number; influencer_min_cart_value: number }
/** Percent each side pays; we pay what is left. */
export type Shares = { shopper: number; seller: number }
export type CancelCase = { keep_fees: boolean; seller_charge: number }
export type ShippedCase = CancelCase & { forward: Shares; return: Shares; gateway: Shares }
export type CancelCaseId = "shopper_cancelled" | "seller_cancelled"
export type ShippedCaseId = "refused_prepaid" | "not_reached_prepaid" | "refused_cod" | "courier_failed" | "return_changed_mind" | "return_fit" | "return_seller_fault"
export type CaseRules = Record<CancelCaseId, CancelCase> & Record<ShippedCaseId, ShippedCase>
export type CostRules = { return_courier: number; gateway_percent: number; courier_out: number; packaging: number; running: number }
export type PayoutRules = { days_after_delivery: number }
export type MoneyRules = { discounts: DiscountRules; cases: CaseRules; costs: CostRules; payouts: PayoutRules; refusals: { charge_next_order: boolean } }
export type MoneyVersion = { id: string; effective_from: string; rules: MoneyRules; note: string | null; created_at: string }
export type MoneyOverview = { current: { version: string; effective_from: string | null; rules: MoneyRules }; versions: MoneyVersion[]; count: number }
export type CouponMoney = { platform_share_percent: number | null; influencer: boolean; min_cart_value: number | null }
export const MONEY_PAGE_SIZE = 20

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...init, headers: { "content-type": "application/json" } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
  return body as T
}

export const useMoneyRules = (offset: number) =>
  useQuery({ queryKey: ["sbm-money-rules", offset], queryFn: () => call<MoneyOverview>(`/admin/v1/money-rules?limit=${MONEY_PAGE_SIZE}&offset=${offset}`) })

export const usePublishMoneyRules = () => {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { effective_from?: string; note?: string; rules: MoneyRules }) => call("/admin/v1/money-rules", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-money-rules"] }),
  })
}

export const useRemovePlannedMoneyRules = () => {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => call(`/admin/v1/money-rules/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-money-rules"] }),
  })
}

export const useCouponMoney = (promotionId: string) =>
  useQuery({ queryKey: ["sbm-coupon-money", promotionId], queryFn: () => call<{ money: CouponMoney; rules: DiscountRules }>(`/admin/v1/promotions/${promotionId}/money`) })

export const useSaveCouponMoney = (promotionId: string) => {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (money: CouponMoney) => call(`/admin/v1/promotions/${promotionId}/money`, { method: "POST", body: JSON.stringify(money) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["sbm-coupon-money", promotionId] }),
  })
}

export const inr = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
/** A typed amount, or null when it isn't a plain number up to `max` with at most 2 decimals. */
export const readAmount = (v: string, max: number) => (/^\d+(\.\d{1,2})?$/.test(v.trim()) && Number(v) <= max ? Number(v) : null)
/** "we pay", "the seller pays", or the split. */
export const whoPaysText = (share: number) => (share === 100 ? "We pay" : share === 0 ? "The seller pays" : `We pay ${share}%, the seller ${Math.round((100 - share) * 100) / 100}%`)

/** "shopper 100%", "we pay 50%, seller 50%": who pays one cost. */
export const sharesText = (s: Shares) => {
  const ours = Math.round((100 - s.shopper - s.seller) * 100) / 100
  const parts = [["shopper", s.shopper], ["seller", s.seller], ["us", ours]] as const
  const paying = parts.filter(([, n]) => n > 0)
  return paying.length === 1 ? paying[0][0] : paying.map(([who, n]) => `${who} ${n}%`).join(", ")
}
