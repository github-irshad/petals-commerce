"use server"

import { cookies as nextCookies } from "next/headers"
import { revalidateTag } from "next/cache"
import { forwardedClient } from "@lib/forwarded-client"
import type { ProductCardData } from "@modules/ui"
import { getAuthHeaders, getCacheTag } from "./cookies"

/*
 * Wishlist (board #165, API #86). Signed-out shoppers who tap a heart are
 * sent to sign in; the product waits in a short-lived HTTP-only cookie and
 * is saved right after they sign in (see resumePendingWish), then they go
 * back to where they were.
 */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
const PENDING = "_sbm_pending_wish"
const PRODUCT = /^prod_[A-Za-z0-9]{1,60}$/

async function call(path: string, method: "GET" | "POST" | "DELETE", body?: object) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "",
      ...(await getAuthHeaders()),
      ...(await forwardedClient()),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  })
  return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> }
}

const signedIn = async () => "authorization" in (await getAuthHeaders())
const refresh = async () => revalidateTag(await getCacheTag("wishlist"), { expire: 0 })

/** Saved product ids for the hearts; empty when signed out. */
export async function getWishlistIds(): Promise<string[]> {
  if (!(await signedIn())) return []
  try {
    const r = await call("/store/v1/wishlist/ids", "GET")
    return r.status === 200 && Array.isArray(r.data.product_ids) ? (r.data.product_ids as string[]) : []
  } catch {
    return []
  }
}

export type WishResult = { ok: true } | { ok: false; signIn?: boolean; message: string }

/** Path inside this storefront to come back to after signing in, e.g. /in/products/linen-kurta. */
const safeNext = (next: string) => (/^\/[a-z]{2}(\/[A-Za-z0-9\-_/.]*)?(\?[A-Za-z0-9=&\-_%.]*)?$/.test(next) && !next.startsWith("//") ? next : null)

export async function toggleWishlist(productId: string, save: boolean, next: string): Promise<WishResult> {
  if (!PRODUCT.test(productId)) return { ok: false, message: "We couldn't find that product." }
  if (!(await signedIn())) {
    if (save) {
      const jar = await nextCookies()
      jar.set(PENDING, JSON.stringify({ p: productId, n: safeNext(next) }), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 15 * 60 })
    }
    return { ok: false, signIn: true, message: "Sign in to save products to your wishlist." }
  }
  try {
    const r = save ? await call("/store/v1/wishlist", "POST", { product_id: productId }) : await call(`/store/v1/wishlist/${productId}`, "DELETE")
    if (r.status === 401) return { ok: false, signIn: true, message: "Your session has ended. Please sign in again." }
    if (r.status !== 200) {
      const m = typeof r.data.message === "string" && !/^Invalid request/i.test(r.data.message) ? r.data.message : "We couldn't update your wishlist."
      return { ok: false, message: m }
    }
    await refresh()
    return { ok: true }
  } catch {
    return { ok: false, message: "We couldn't update your wishlist. Check your connection and try again." }
  }
}

/** Right after sign-in: save the product a signed-out shopper tapped. Returns where to go next, if anywhere. */
export async function resumePendingWish(): Promise<string | null> {
  const jar = await nextCookies()
  const raw = jar.get(PENDING)?.value
  if (!raw) return null
  jar.set(PENDING, "", { maxAge: -1, path: "/" })
  try {
    const { p, n } = JSON.parse(raw) as { p?: string; n?: string | null }
    if (p && PRODUCT.test(p)) {
      await call("/store/v1/wishlist", "POST", { product_id: p }).catch(() => undefined)
      await refresh()
    }
    return n ? safeNext(n) : null
  } catch {
    return null
  }
}

export type WishlistPage = { cards: (ProductCardData & { id: string })[]; count: number } | null

export async function listWishlist(countryCode: string): Promise<WishlistPage> {
  if (!(await signedIn())) return null
  try {
    const r = await call("/store/v1/wishlist?limit=48", "GET")
    if (r.status !== 200) return null
    const products = (r.data.products ?? []) as (ProductCardData & { id: string; handle: string })[]
    return { count: Number(r.data.count) || products.length, cards: products.map((p) => ({ ...p, href: `/${countryCode}/products/${p.handle}` })) }
  } catch {
    return null
  }
}
