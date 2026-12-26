"use server"

import { PACKAGE_FIELDS, readPackage, type PackageText } from "./package-size"
import { backend, getSellerToken } from "./session"

/*
 * Products table actions (board #108). Values are checked here for quick
 * messages; the backend checks everything again (ownership, MRP, review lock).
 */
export type VariantEditResult = {
  ok: boolean
  message?: string
  sessionExpired?: boolean
  variant?: { price?: number; stock?: number; fees?: number; you_get?: number }
  backToReview?: boolean
}

const ID = /^[a-z]+_[0-9A-Z]{10,40}$/

export async function editVariant(input: { productId: string; variantId: string; price?: number; quantity?: number }): Promise<VariantEditResult> {
  if (!ID.test(input.productId) || !ID.test(input.variantId)) return { ok: false, message: "This product couldn't be found." }
  const body: Record<string, number> = {}
  if (input.price !== undefined) {
    if (!Number.isInteger(input.price) || input.price < 1 || input.price > 10_000_000) return { ok: false, message: "Enter a price in whole rupees." }
    body.price = input.price
  }
  if (input.quantity !== undefined) {
    if (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > 100_000) return { ok: false, message: "Enter stock as a whole number." }
    body.quantity = input.quantity
  }
  if (!Object.keys(body).length) return { ok: false, message: "Nothing to change." }
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }
  const res = await backend<{ variant: VariantEditResult["variant"]; back_to_review: boolean }>(
    `/seller/v1/products/${input.productId}/variants/${input.variantId}`,
    { token, body }
  )
  if (!res.ok) return { ok: false, sessionExpired: res.status === 401, message: res.message }
  return { ok: true, variant: res.data.variant, backToReview: res.data.back_to_review }
}

/** Saves a variant's packed weight and size (#207). */
export async function savePackage(input: { productId: string; variantId: string; size: PackageText }): Promise<{ ok: boolean; message?: string; sessionExpired?: boolean }> {
  if (!ID.test(input.productId) || !ID.test(input.variantId)) return { ok: false, message: "This product couldn't be found." }
  const { values, errors } = readPackage(input.size, true)
  const wrong = PACKAGE_FIELDS.find((k) => errors[k])
  if (wrong) return { ok: false, message: errors[wrong] }
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }
  const res = await backend(`/seller/v1/products/${input.productId}/variants/${input.variantId}`, { token, body: values })
  return res.ok ? { ok: true } : { ok: false, sessionExpired: res.status === 401, message: res.message }
}

/** Send for review (draft, sent back, inactive) or take off sale (live, pending). */
export async function moveProduct(input: { productId: string; move: "submit" | "deactivate" }): Promise<{ ok: boolean; message?: string; sessionExpired?: boolean }> {
  if (!ID.test(input.productId) || !["submit", "deactivate"].includes(input.move)) return { ok: false, message: "This product couldn't be found." }
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }
  const res = await backend(`/seller/v1/products/${input.productId}/${input.move}`, { token, body: {} })
  return res.ok ? { ok: true } : { ok: false, sessionExpired: res.status === 401, message: res.message }
}
