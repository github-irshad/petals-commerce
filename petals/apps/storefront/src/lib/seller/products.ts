import "server-only"
import { backend, getSellerToken } from "./session"

/** Shape of GET /seller/v1/products (docs/api/openapi.json). */
export type ListingStatus = "draft" | "pending" | "live" | "sent_back" | "inactive"
export type SellerVariant = {
  id: string
  title: string
  sku: string | null
  price: number | null
  mrp: number | null
  stock: number | null
  fees: number | null
  you_get: number | null
  /** Packed weight in grams and size in cm (#207). */
  weight: number | null
  length: number | null
  width: number | null
  height: number | null
  package_missing: boolean
}
export type SellerProduct = {
  id: string
  title: string
  thumbnail: string | null
  brand: string | null
  tracks_batches: boolean
  listing: { status: ListingStatus; sent_back_reason: string | null; submitted_at: string | null; reviewed_at: string | null }
  variants: SellerVariant[]
}
export type SellerProductPage = { products: SellerProduct[]; count: number; tabs: Record<ListingStatus, number>; limit: number; offset: number }

export const STATUSES: ListingStatus[] = ["draft", "pending", "live", "sent_back", "inactive"]
export const PAGE_SIZE = 20

export async function getSellerProducts(params: { status?: ListingStatus; q?: string; page?: number }): Promise<
  { state: "ok"; data: SellerProductPage } | { state: "expired" } | { state: "error"; message: string }
> {
  const token = await getSellerToken()
  if (!token) return { state: "expired" }
  const qs = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(((params.page ?? 1) - 1) * PAGE_SIZE) })
  if (params.status) qs.set("status", params.status)
  if (params.q) qs.set("q", params.q)
  const res = await backend<SellerProductPage>(`/seller/v1/products?${qs}`, { token })
  if (res.ok) return { state: "ok", data: res.data }
  if (res.status === 401) return { state: "expired" }
  return { state: "error", message: res.message }
}
