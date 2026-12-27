import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/** Money rules (#266), via /admin/v1/money-rules. The server checks every rule in full (src/lib/money-rules.ts). */
export type DiscountRules = { platform_share_percent: number; max_percent: number; influencer_min_cart_value: number }
export type MoneyRules = { discounts: DiscountRules }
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

export const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
/** A typed amount, or null when it isn't a plain number up to `max` with at most 2 decimals. */
export const readAmount = (v: string, max: number) => (/^\d+(\.\d{1,2})?$/.test(v.trim()) && Number(v) <= max ? Number(v) : null)
/** "we pay", "the seller pays", or the split. */
export const whoPaysText = (share: number) => (share === 100 ? "We pay" : share === 0 ? "The seller pays" : `We pay ${share}%, the seller ${Math.round((100 - share) * 100) / 100}%`)
