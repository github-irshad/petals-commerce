"use server"

import { cache } from "react"
import { endThisSession } from "./account-devices"
import { sdk } from "@lib/config"
import { HttpTypes } from "@medusajs/types"
import { revalidateTag } from "next/cache"
import { redirect } from "next/navigation"
import {
  getAuthHeaders,
  getCacheTag,
  getCartId,
  endSession,
  removeCartId,
  setCartId,
} from "./cookies"

// Never stored: a device signed out from another one (#206) must stop showing
// the account at once. `cache` shares the answer within one page load.
const loadCustomer = cache(async (): Promise<HttpTypes.StoreCustomer | null> => {
  const headers = await getAuthHeaders()
  if (!("authorization" in headers)) return null
  return sdk.client
    .fetch<{ customer: HttpTypes.StoreCustomer }>(`/store/customers/me`, { method: "GET", headers, cache: "no-store" })
    .then(({ customer }) => customer)
    .catch(() => null)
})

export const retrieveCustomer = async (): Promise<HttpTypes.StoreCustomer | null> => loadCustomer()

export async function signout(countryCode: string) {
  await endThisSession()
  await sdk.auth.logout().catch(() => undefined)

  await endSession()

  const customerCacheTag = await getCacheTag("customers")
  revalidateTag(customerCacheTag, { expire: 0 })

  await removeCartId()

  const cartCacheTag = await getCacheTag("carts")
  revalidateTag(cartCacheTag, { expire: 0 })

  redirect(`/${countryCode}/account`)
}

/**
 * The signed-in shopper's account bag (#79), the same on every device. This
 * device's guest bag is sent along: its items move into the account bag, or
 * it becomes the account bag. The bag cookie then points at the result.
 */
export async function transferCart(): Promise<string | null> {
  const headers = await getAuthHeaders()
  if (!("authorization" in headers)) return null

  const cookieId = await getCartId()
  const guest = cookieId && /^cart_[A-Za-z0-9]{1,60}$/.test(cookieId) ? cookieId : undefined
  const { cart_id } = await sdk.client.fetch<{ cart_id: string | null }>("/store/v1/carts/mine", {
    method: "POST",
    body: guest ? { cart_id: guest } : {},
    headers,
    cache: "no-store",
  })
  if (cart_id && cart_id !== cookieId) await setCartId(cart_id)

  const cartCacheTag = await getCacheTag("carts")
  revalidateTag(cartCacheTag, { expire: 0 })
  return cart_id
}

