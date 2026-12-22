"use server"

import { revalidateTag } from "next/cache"
import { sdk } from "@lib/config"
import { getAuthHeaders, getCacheTag, getCartId } from "./cookies"
import { getBagDelivery } from "./delivery"

/*
 * Checkout steps that change the bag (#174, #175). Each one acts on the
 * visitor's own bag (cookie) and, where an account is involved, only on
 * that account's data, read on the server. Returns a shopper-safe message.
 */

export type CheckoutResult = { ok: true } | { ok: false; message: string }

type SavedAddress = {
  id: string
  first_name?: string | null
  last_name?: string | null
  company?: string | null
  phone?: string | null
  address_1?: string | null
  address_2?: string | null
  city?: string | null
  province?: string | null
  postal_code?: string | null
}

const refreshCart = async () => {
  revalidateTag(await getCacheTag("carts"), { expire: 0 })
  revalidateTag(await getCacheTag("fulfillment"), { expire: 0 })
}

const toCartAddress = (a: SavedAddress) => ({
  first_name: a.first_name ?? "",
  last_name: a.last_name ?? "",
  phone: a.phone ?? "",
  address_1: a.address_1 ?? "",
  address_2: a.address_2 ?? "",
  city: a.city ?? "",
  province: a.province ?? "",
  postal_code: a.postal_code ?? "",
  country_code: "in",
})

/** "Deliver here" (#174): one of the shopper's saved addresses becomes the bag's delivery and billing address. */
export async function deliverHere(addressId: string): Promise<CheckoutResult> {
  const headers = await getAuthHeaders()
  const cartId = await getCartId()
  if (!("authorization" in headers)) return { ok: false, message: "Your session has ended. Please sign in again." }
  if (!cartId || !/^[A-Za-z0-9_]{1,64}$/.test(String(addressId))) return { ok: false, message: "Choose an address." }
  try {
    // Only the signed-in shopper's own addresses (never an id from another account).
    const { customer } = await sdk.client.fetch<{ customer: { addresses?: SavedAddress[] } }>("/store/customers/me", {
      query: { fields: "id,*addresses" },
      headers,
      cache: "no-store",
    })
    const address = customer.addresses?.find((a) => a.id === addressId)
    if (!address) return { ok: false, message: "That address no longer exists." }
    const cart = toCartAddress(address)
    await sdk.store.cart.update(cartId, { shipping_address: cart, billing_address: cart }, {}, headers)
    await refreshCart()
    const quote = await getBagDelivery(cartId)
    if (!quote) return { ok: false, message: "We couldn't check delivery to this address. Please try again." }
    if (!quote.deliverable) {
      return {
        ok: false,
        message:
          quote.reason === "too_heavy"
            ? "One package is too heavy for us to ship. Remove an item from your bag, or choose another address."
            : `We don't deliver to PIN code ${address.postal_code} yet. Choose another address.`,
      }
    }
    return { ok: true }
  } catch (e) {
    const m = e instanceof Error ? e.message : ""
    if (/PIN code|state|mobile|India/i.test(m) && m.length < 120) return { ok: false, message: m }
    return { ok: false, message: "We couldn't use this address. Please try again." }
  }
}

/** The signed-in shopper's saved addresses for step 2 (newest last), or [] when signed out. */
export async function myCheckoutAddresses() {
  const headers = await getAuthHeaders()
  if (!("authorization" in headers)) return []
  try {
    const { customer } = await sdk.client.fetch<{ customer: { addresses?: (SavedAddress & { address_name?: string | null; is_default_shipping?: boolean; created_at?: string | null })[] } }>(
      "/store/customers/me",
      { query: { fields: "id,*addresses" }, headers, cache: "no-store" }
    )
    return (customer.addresses ?? [])
      .map((a) => ({
        id: a.id,
        address_name: a.address_name ?? null,
        first_name: a.first_name ?? null,
        last_name: a.last_name ?? null,
        phone: a.phone ?? null,
        address_1: a.address_1 ?? null,
        address_2: a.address_2 ?? null,
        city: a.city ?? null,
        province: a.province ?? null,
        postal_code: a.postal_code ?? null,
        is_default_shipping: !!a.is_default_shipping,
        created_at: a.created_at ?? null,
      }))
      .sort((a, b) => ((a.created_at ?? "") > (b.created_at ?? "") ? 1 : -1))
  } catch {
    return []
  }
}
