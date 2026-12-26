"use server"

import { backend, getSellerToken } from "./session"

export type FeePreview = { price: number; fees: number; you_get: number }

const ID = /^[a-z]+_[0-9A-Za-z]{10,40}$/

/** "You get" for prices typed in the add-product form (#120). Null when it can't be worked out right now. */
export async function previewFees(categoryId: string, prices: number[]): Promise<FeePreview[] | null> {
  if (typeof categoryId !== "string" || !ID.test(categoryId) || !Array.isArray(prices)) return null
  const asked = Array.from(new Set(prices)).filter((p) => Number.isInteger(p) && p >= 1 && p <= 10_000_000).slice(0, 100)
  if (!asked.length) return []
  const token = await getSellerToken()
  if (!token) return null
  const res = await backend<{ previews: FeePreview[] }>("/seller/v1/fees/preview", { token, body: { category_id: categoryId, prices: asked } })
  return res.ok ? res.data.previews : null
}
