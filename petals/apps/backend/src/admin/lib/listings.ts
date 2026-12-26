import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/**
 * Data for Mike's product review screen (board #105). The admin runs on the
 * backend's own origin, so requests use the admin session cookie.
 */
export type ListingStatus = "draft" | "pending" | "live" | "sent_back" | "inactive"

export const STATUS_LABEL: Record<ListingStatus, string> = {
  draft: "Draft",
  pending: "Waiting for review",
  live: "Live",
  sent_back: "Sent back",
  inactive: "Inactive",
}
export const STATUS_COLOR: Record<ListingStatus, "grey" | "orange" | "green" | "red"> = {
  draft: "grey",
  pending: "orange",
  live: "green",
  sent_back: "red",
  inactive: "grey",
}
export const DECISION_LABEL: Record<string, string> = {
  submitted: "Sent for review",
  approved: "Approved",
  sent_back: "Sent back",
  deactivated: "Deactivated",
  price_change: "Back to review: price changed by more than 30%",
}

export type QueueRow = {
  id: string
  status: ListingStatus
  submitted_at: string | null
  sent_back_reason: string | null
  product: { id: string; title: string; handle: string; thumbnail: string | null; seller: { id: string; display_name: string } | null } | null
}

export type ListingDetail = {
  product: { id: string; title: string; status: string; seller: { id: string; display_name: string } | null }
  listing: {
    id: string
    status: ListingStatus
    submitted_at: string | null
    reviewed_at: string | null
    sent_back_reason: string | null
    reviews: { id: string; decision: string; reason: string | null; actor: string; actor_type: string; at: string }[]
  } | null
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.message || "Something went wrong. Please try again.")
  return body as T
}

export const PAGE_SIZE = 20

export function useQueue(status: ListingStatus, offset: number) {
  return useQuery({
    queryKey: ["sbm-listings", status, offset],
    queryFn: () =>
      call<{ listings: QueueRow[]; count: number }>(`/admin/v1/listings?status=${status}&limit=${PAGE_SIZE}&offset=${offset}`),
  })
}

export function useListing(productId: string | null) {
  return useQuery({
    queryKey: ["sbm-listing", productId],
    enabled: !!productId,
    queryFn: () => call<ListingDetail>(`/admin/v1/products/${productId}/listing`),
  })
}

export type ProductPreview = {
  id: string
  title: string
  subtitle: string | null
  description: string | null
  thumbnail: string | null
  images: { id: string; url: string }[]
  categories: { id: string; name: string }[]
  variants: { id: string; title: string; sku: string | null; weight: number | null; length: number | null; width: number | null; height: number | null; prices: { amount: number; currency_code: string }[] }[]
}

export function useProductPreview(productId: string | null) {
  return useQuery({
    queryKey: ["sbm-product-preview", productId],
    enabled: !!productId,
    queryFn: () =>
      call<{ product: ProductPreview }>(
        `/admin/products/${productId}?fields=id,title,subtitle,description,thumbnail,*images,*categories,*variants,*variants.prices`
      ),
  })
}

export function useDecision(productId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { action: "approve" | "send_back" | "deactivate"; reason?: string }) =>
      call<{ listing: { status: ListingStatus } }>(`/admin/v1/products/${productId}/listing/decision`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["sbm-listings"] })
      client.invalidateQueries({ queryKey: ["sbm-listing", productId] })
      // The product page's own data (status) changes too.
      client.invalidateQueries({ queryKey: ["products"] })
    },
  })
}

export const formatPrice = (amount: number, currency: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: currency.toUpperCase(), maximumFractionDigits: 0 }).format(amount)

export const formatDate = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso)) : "—"
