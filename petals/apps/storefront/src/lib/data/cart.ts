"use server"

import { sdk } from "@lib/config"
import { couponMessage } from "@lib/util/coupon-message"
import medusaError from "@lib/util/medusa-error"
import { HttpTypes } from "@medusajs/types"
import { revalidateTag } from "next/cache"
import { cache } from "react"
import {
  getAuthHeaders,
  getCacheOptions,
  getCacheTag,
  getCartId,
  setCartId,
} from "./cookies"
import { getRegion } from "./regions"
import { getLocale } from "./locale-actions"
import { transferCart } from "./customer"

/**
 * True when the bag's order has already been placed. Razorpay's webhook or the
 * payment check can place it without this browser, so nothing here cleared the
 * cached bag or its cookie: always asked fresh, once per page.
 */
const bagFinished = cache(async (id: string): Promise<boolean> => {
  const headers = await getAuthHeaders()
  return sdk.client
    .fetch<{ cart: { completed_at?: string | null } }>(`/store/carts/${encodeURIComponent(id)}`, { query: { fields: "id,completed_at" }, headers, cache: "no-store" })
    .then(({ cart }) => !!cart.completed_at)
    .catch(() => false) // Can't tell: keep the bag rather than lose it.
})

/** The visitor's bag if its order has already been placed (checkout sends them to that order). */
export async function finishedBagId(): Promise<string | null> {
  const id = await getCartId()
  return id && (await bagFinished(id)) ? id : null
}

/**
 * Retrieves a cart by its ID. If no ID is provided, it will use the cart ID from the cookies.
 * A bag whose order has been placed counts as no bag, so the next Add to bag starts a new one.
 * @param cartId - optional - The ID of the cart to retrieve.
 * @returns The cart object if found, or null if not found.
 */
export async function retrieveCart(cartId?: string, fields?: string) {
  const id = cartId || (await getCartId())
  fields ??=
    "*items, *region, *items.product, *items.variant, *items.thumbnail, *items.metadata, +items.total, *promotions, +shipping_methods.name"

  if (!id) {
    return null
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  const next = {
    ...(await getCacheOptions("carts")),
  }

  const [finished, cart] = await Promise.all([
    bagFinished(id),
    sdk.client
      .fetch<HttpTypes.StoreCartResponse>(`/store/carts/${id}`, {
        method: "GET",
        query: {
          fields,
        },
        headers,
        next,
        cache: "force-cache",
      })
      .then(({ cart }: { cart: HttpTypes.StoreCart }) => cart)
      .catch(() => null),
  ])
  return finished ? null : cart
}

export async function getOrSetCart(countryCode: string) {
  const region = await getRegion(countryCode)

  if (!region) {
    throw new Error(`Region not found for country code: ${countryCode}`)
  }

  let cart = await retrieveCart(undefined, "id,region_id")

  const headers = {
    ...(await getAuthHeaders()),
  }

  // Signed in on a device with no bag yet: use the account bag (#79).
  if (!cart && "authorization" in headers) {
    const mine = await transferCart().catch(() => null)
    if (mine) cart = await retrieveCart(mine, "id,region_id")
  }

  if (!cart) {
    const locale = await getLocale()
    const cartResp = await sdk.store.cart.create(
      { region_id: region.id, locale: locale || undefined },
      {},
      headers
    )
    cart = cartResp.cart

    await setCartId(cart.id)

    const cartCacheTag = await getCacheTag("carts")
    revalidateTag(cartCacheTag, { expire: 0 })
  }

  if (cart && cart?.region_id !== region.id) {
    await sdk.store.cart.update(cart.id, { region_id: region.id }, {}, headers)
    const cartCacheTag = await getCacheTag("carts")
    revalidateTag(cartCacheTag, { expire: 0 })
  }

  return cart
}

export async function updateCart(data: HttpTypes.StoreUpdateCart) {
  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("No existing cart found, please create one before updating")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  return sdk.store.cart
    .update(cartId, data, {}, headers)
    .then(async ({ cart }: { cart: HttpTypes.StoreCart }) => {
      const cartCacheTag = await getCacheTag("carts")
      revalidateTag(cartCacheTag, { expire: 0 })

      const fulfillmentCacheTag = await getCacheTag("fulfillment")
      revalidateTag(fulfillmentCacheTag, { expire: 0 })

      return cart
    })
    .catch(medusaError)
}

export async function addToCart({
  variantId,
  quantity,
  countryCode,
}: {
  variantId: string
  quantity: number
  countryCode: string
}) {
  if (!variantId) {
    throw new Error("Missing variant ID when adding to cart")
  }

  const cart = await getOrSetCart(countryCode)

  if (!cart) {
    throw new Error("Error retrieving or creating cart")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  await sdk.store.cart
    .createLineItem(
      cart.id,
      {
        variant_id: variantId,
        quantity,
      },
      {},
      headers
    )
    .then(async () => {
      const cartCacheTag = await getCacheTag("carts")
      revalidateTag(cartCacheTag, { expire: 0 })

      const fulfillmentCacheTag = await getCacheTag("fulfillment")
      revalidateTag(fulfillmentCacheTag, { expire: 0 })
    })
    .catch(medusaError)
}

/** Bag limits (#79) the shopper should see as they are; other failures get the caller's own message. */
const BAG_LIMIT = /You can have up to \d+ of one item in your bag\.|Your bag can hold up to \d+ different items\. Remove one to add this\./

/** addToCart for client components: returns a shopper-safe message instead of throwing (server action errors are hidden in production). */
export async function addToBag(input: { variantId: string; quantity: number; countryCode: string }): Promise<{ ok: true } | { ok: false; message: string | null }> {
  try {
    await addToCart(input)
    return { ok: true }
  } catch (e) {
    const m = e instanceof Error ? e.message : ""
    return { ok: false, message: m.match(BAG_LIMIT)?.[0] ?? null }
  }
}

type BagResult = { ok: true } | { ok: false; message: string }
const BAG_TRY_AGAIN = "We couldn't update your bag. Please try again."
const LINE = /^cali_[A-Za-z0-9]{1,60}$/

/** Quantity −/+ on the bag page (#171): a shopper-safe message instead of throwing. */
export async function changeBagLine(lineId: string, quantity: number): Promise<BagResult> {
  if (!LINE.test(String(lineId)) || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) return { ok: false, message: BAG_TRY_AGAIN }
  try {
    await updateLineItem({ lineId, quantity })
    return { ok: true }
  } catch (e) {
    const m = e instanceof Error ? e.message : ""
    if (BAG_LIMIT.test(m)) return { ok: false, message: m.match(BAG_LIMIT)![0] }
    if (/inventory|stock/i.test(m)) return { ok: false, message: "No more in stock right now." }
    return { ok: false, message: BAG_TRY_AGAIN }
  }
}

/** Remove on the bag page (#171). */
export async function removeBagLine(lineId: string): Promise<BagResult> {
  if (!LINE.test(String(lineId))) return { ok: false, message: BAG_TRY_AGAIN }
  try {
    await deleteLineItem(lineId)
    return { ok: true }
  } catch {
    return { ok: false, message: BAG_TRY_AGAIN }
  }
}

export async function updateLineItem({
  lineId,
  quantity,
}: {
  lineId: string
  quantity: number
}) {
  if (!lineId) {
    throw new Error("Missing lineItem ID when updating line item")
  }

  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("Missing cart ID when updating line item")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  await sdk.store.cart
    .updateLineItem(cartId, lineId, { quantity }, {}, headers)
    .then(async () => {
      const cartCacheTag = await getCacheTag("carts")
      revalidateTag(cartCacheTag, { expire: 0 })

      const fulfillmentCacheTag = await getCacheTag("fulfillment")
      revalidateTag(fulfillmentCacheTag, { expire: 0 })
    })
    .catch(medusaError)
}

export async function deleteLineItem(lineId: string) {
  if (!lineId) {
    throw new Error("Missing lineItem ID when deleting line item")
  }

  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("Missing cart ID when deleting line item")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  await sdk.store.cart
    .deleteLineItem(cartId, lineId, {}, headers)
    .then(async () => {
      const cartCacheTag = await getCacheTag("carts")
      revalidateTag(cartCacheTag, { expire: 0 })

      const fulfillmentCacheTag = await getCacheTag("fulfillment")
      revalidateTag(fulfillmentCacheTag, { expire: 0 })
    })
    .catch(medusaError)
}

export async function initiatePaymentSession(
  cart: HttpTypes.StoreCart,
  data: HttpTypes.StoreInitializePaymentSession
) {
  const headers = {
    ...(await getAuthHeaders()),
  }

  return sdk.store.payment
    .initiatePaymentSession(cart, data, {}, headers)
    .then(async (resp) => {
      const cartCacheTag = await getCacheTag("carts")
      revalidateTag(cartCacheTag, { expire: 0 })
      return resp
    })
    .catch(medusaError)
}

export async function applyPromotions(codes: string[]) {
  const cartId = await getCartId()

  if (!cartId) {
    throw new Error("No existing cart found")
  }

  const headers = {
    ...(await getAuthHeaders()),
  }

  return sdk.store.cart
    .update(cartId, { promo_codes: codes }, {}, headers)
    .then(async () => {
      const cartCacheTag = await getCacheTag("carts")
      revalidateTag(cartCacheTag, { expire: 0 })

      const fulfillmentCacheTag = await getCacheTag("fulfillment")
      revalidateTag(fulfillmentCacheTag, { expire: 0 })
    })
    .catch(medusaError)
}

const CODE = /^[A-Za-z0-9_-]{2,40}$/

/** Coupon on the bag page (#171): applies or removes one code, with a shopper-safe message. */
export async function changeBagCoupon(code: string, apply: boolean, current: string[]): Promise<{ ok: true } | { ok: false; message: string }> {
  const c = String(code ?? "").trim().toUpperCase()
  if (!CODE.test(c)) return { ok: false, message: "Enter a valid coupon code." }
  const kept = (current ?? []).map((x) => String(x).toUpperCase()).filter((x) => CODE.test(x) && x !== c).slice(0, 5)
  try {
    await applyPromotions(apply ? [...kept, c] : kept)
    if (apply) {
      const cart = await retrieveCart(undefined, "id,*promotions")
      const applied = (cart?.promotions ?? []).some((p) => p.code?.toUpperCase() === c)
      if (!applied) return { ok: false, message: "That code doesn't apply to this bag." }
    }
    return { ok: true }
  } catch (e) {
    const limit = apply ? couponMessage(e) : null
    if (limit) return { ok: false, message: limit }
    return { ok: false, message: apply ? "That code isn't valid or has expired." : "We couldn't remove the code. Please try again." }
  }
}
