"use server"

import type { PackageNumbers } from "./package-size"
import { backend, getSellerToken } from "./session"

/*
 * Add-product form (board #109). Saves a draft in steps the backend already
 * offers: the product with its variants and stock, then its brand, details
 * and legal label. Photos and the lab report go up afterwards through the
 * upload routes (they are too big for a server action). If a later step
 * fails, the draft is kept and the seller is told what to fix.
 */
export type NewProduct = {
  category_id: string
  title: string
  description?: string
  brand?: string
  hs_code?: string
  pick_note?: string
  axes: string[]
  variants: { values: string[]; sku?: string; price: number; mrp: number; quantity: number; size?: PackageNumbers }[]
  attributes: Record<string, string | number | boolean | string[]>
  declaration: {
    generic_name: string
    manufacturer: { name: string; address: string }
    country_of_origin: string
    importer?: { name: string; address: string } | null
    net_quantity: { value: number; unit: string }
    consumer_care: { name: string; phone: string; email: string; address: string }
    // Terms, or "No warranty" (EC-285); empty on a draft that hasn't said yet
    warranty: string
  }
}

export type SaveResult = { ok: boolean; productId?: string; message?: string; sessionExpired?: boolean; partial?: boolean }

const sizeOf = (s: PackageNumbers = {}) => ({
  ...(s.weight ? { weight: s.weight } : {}),
  ...(s.length && s.width && s.height ? { length: s.length, width: s.width, height: s.height } : {}),
})
const clean = (s: string | undefined, max: number) => (s ?? "").trim().slice(0, max)

export async function createProductDraft(input: NewProduct): Promise<SaveResult> {
  const token = await getSellerToken()
  if (!token) return { ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }
  const title = clean(input.title, 200)
  if (!title) return { ok: false, message: "Enter the product name." }
  if (!input.variants.length || input.variants.length > 100) return { ok: false, message: "Add at least one variant." }
  if (input.axes.length < 1 || input.axes.length > 3) return { ok: false, message: "Choose how the variants differ." }

  // Variant titles are their option values ("M / Blue"), unique per product.
  const variants = input.variants.map((v) => ({
    title: v.values.join(" / ").slice(0, 80),
    ...(v.sku?.trim() ? { sku: v.sku.trim() } : {}),
    options: Object.fromEntries(input.axes.map((a, i) => [a, v.values[i]])),
    price: v.price,
    quantity: v.quantity,
    ...sizeOf(v.size),
  }))
  const options = input.axes.map((a, i) => ({ title: a, values: Array.from(new Set(input.variants.map((v) => v.values[i]))) }))

  const created = await backend<{ product: { id: string } }>("/seller/v1/products", {
    token,
    body: {
      title,
      category_id: input.category_id,
      ...(clean(input.description, 5000) ? { description: clean(input.description, 5000) } : {}),
      ...(clean(input.hs_code, 8) ? { hs_code: clean(input.hs_code, 8) } : {}),
      ...(clean(input.pick_note, 70) ? { pick_note: clean(input.pick_note, 70) } : {}),
      options,
      variants,
    },
  })
  if (!created.ok) return { ok: false, sessionExpired: created.status === 401, message: created.message }
  const productId = created.data.product.id
  const later = (message: string, status: number): SaveResult => ({
    ok: false,
    partial: true,
    productId,
    sessionExpired: status === 401,
    message: `Your draft is saved, but ${message} You can fix it from Products.`,
  })

  if (clean(input.brand, 60)) {
    const r = await backend(`/seller/v1/products/${productId}/brand`, { token, body: { name: clean(input.brand, 60) } })
    if (!r.ok) return later(`the brand wasn't: ${r.message}`, r.status)
  }
  if (Object.keys(input.attributes).length) {
    const r = await backend(`/seller/v1/products/${productId}/attributes`, { token, body: { values: input.attributes } })
    if (!r.ok) return later(`the product details weren't: ${r.message}`, r.status)
  }
  // MRP is per variant id, so read the new ids back by title.
  const detail = await backend<{ product: { variants: { id: string; title: string }[] } }>(`/seller/v1/products/${productId}`, { token })
  if (!detail.ok) return later("the legal details weren't.", detail.status)
  const mrp: Record<string, number> = {}
  variants.forEach((v, i) => {
    const id = detail.data.product.variants.find((x) => x.title === v.title)?.id
    if (id) mrp[id] = input.variants[i].mrp
  })
  const d = input.declaration
  const r = await backend(`/seller/v1/products/${productId}/declaration`, {
    token,
    body: {
      generic_name: clean(d.generic_name, 120),
      manufacturer: { name: clean(d.manufacturer.name, 120), address: clean(d.manufacturer.address, 400) },
      country_of_origin: clean(d.country_of_origin, 2).toUpperCase(),
      ...(d.importer?.name ? { importer: { name: clean(d.importer.name, 120), address: clean(d.importer.address, 400) } } : {}),
      net_quantity: d.net_quantity,
      consumer_care: {
        name: clean(d.consumer_care.name, 120),
        phone: clean(d.consumer_care.phone, 20),
        email: clean(d.consumer_care.email, 200),
        address: clean(d.consumer_care.address, 400),
      },
      ...(clean(d.warranty, 500) ? { warranty: clean(d.warranty, 500) } : {}),
      mrp,
    },
  })
  if (!r.ok) return later(`the legal details weren't: ${r.message}`, r.status)
  return { ok: true, productId }
}
