import "server-only"
import { backend, getSellerToken } from "./session"

/** Shape of GET /seller/v1/products/:id/batches (docs/api/openapi.json). */
export type Batch = {
  id: string
  batch_number: string
  made_on: string
  best_before: string
  months_left: number
  quantity: number
  status: "live" | "off_sale" | "expired" | "recalled"
  ships_next: boolean
}
export type ProductBatches = {
  product: { id: string; title: string }
  tracks_batches: boolean
  min_shelf_life_months: number
  variants: { id: string; title: string; on_sale: number; held_back: number; batches: Batch[] }[]
}

export async function getProductBatches(productId: string): Promise<{ state: "ok"; data: ProductBatches } | { state: "expired" } | { state: "not-found" } | { state: "error"; message: string }> {
  const token = await getSellerToken()
  if (!token) return { state: "expired" }
  if (!/^prod_[0-9A-Z]{10,40}$/.test(productId)) return { state: "not-found" }
  const res = await backend<ProductBatches>(`/seller/v1/products/${productId}/batches`, { token })
  if (res.ok) return { state: "ok", data: res.data }
  if (res.status === 401) return { state: "expired" }
  if (res.status === 404) return { state: "not-found" }
  return { state: "error", message: res.message }
}
