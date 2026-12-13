"use server"

import { backend, getSellerToken } from "./session"
import type { ProductBatches } from "./batches"

/* Stock by batch actions (#110). Checked here for quick messages; the backend checks everything again. */
type Result = { ok: boolean; message?: string; sessionExpired?: boolean; data?: ProductBatches }
const ID = /^[a-z]+_[0-9A-Z]{10,40}$/
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

async function call(path: string, body: unknown): Promise<Result> {
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }
  const res = await backend<ProductBatches>(path, { token, body })
  return res.ok ? { ok: true, data: res.data } : { ok: false, sessionExpired: res.status === 401, message: res.message }
}

export async function addBatch(input: { productId: string; variantId: string; batch_number: string; made_on: string; best_before: string; quantity: number }): Promise<Result> {
  if (!ID.test(input.productId) || !ID.test(input.variantId)) return { ok: false, message: "This product couldn't be found." }
  if (!MONTH.test(input.made_on) || !MONTH.test(input.best_before)) return { ok: false, message: "Choose the made and best-before months." }
  if (!Number.isInteger(input.quantity) || input.quantity < 0) return { ok: false, message: "Enter the quantity as a whole number." }
  return call(`/seller/v1/products/${input.productId}/variants/${input.variantId}/batches`, {
    batch_number: input.batch_number.trim().slice(0, 40),
    made_on: input.made_on,
    best_before: input.best_before,
    quantity: input.quantity,
  })
}

export async function changeBatch(input: { productId: string; batchId: string; quantity?: number; recall?: boolean }): Promise<Result> {
  if (!ID.test(input.productId) || !ID.test(input.batchId)) return { ok: false, message: "This batch couldn't be found." }
  if (input.quantity !== undefined && (!Number.isInteger(input.quantity) || input.quantity < 0)) return { ok: false, message: "Enter the quantity as a whole number." }
  return call(`/seller/v1/products/${input.productId}/batches/${input.batchId}`, input.recall ? { recall: true } : { quantity: input.quantity })
}
