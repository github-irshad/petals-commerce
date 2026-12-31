"use server"

import { couponMessage } from "@lib/util/coupon-message"
import { revalidateTag } from "next/cache"
import { sdk } from "@lib/config"
import { HttpTypes } from "@medusajs/types"
import { getAuthHeaders, getCacheTag, getCartId, removeCartId } from "./cookies"
import { finishedBagId } from "./cart"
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
          quote.reason === "seller_away"
            ? "A seller in your bag isn't taking orders right now. Remove their items to check out the rest."
            : quote.reason === "too_heavy"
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

/**
 * "Continue to payment" (#175): puts Standard delivery on the bag. Its price
 * is worked out on the server from the bag's packages (ADR-006), so nothing
 * is sent but the option.
 */
export async function chooseDelivery(): Promise<CheckoutResult> {
  const headers = await getAuthHeaders()
  const cartId = await getCartId()
  if (!cartId) return { ok: false, message: "Your bag has expired. Please go back to your bag." }
  try {
    const quote = await getBagDelivery(cartId)
    if (!quote?.deliverable) return { ok: false, message: "We can't deliver this bag to your address. Change the address or remove an item." }
    const { shipping_options } = await sdk.client.fetch<{ shipping_options: { id: string; provider_id?: string; price_type?: string }[] }>("/store/shipping-options", {
      query: { cart_id: cartId },
      headers,
      cache: "no-store",
    })
    const option = shipping_options.find((o) => o.provider_id?.startsWith("sbm-delivery")) ?? (shipping_options.length === 1 ? shipping_options[0] : undefined)
    if (!option) return { ok: false, message: "Delivery isn't available for this bag right now. Please try again shortly." }
    await sdk.store.cart.addShippingMethod(cartId, { option_id: option.id }, {}, headers)
    await refreshCart()
    return { ok: true }
  } catch {
    return { ok: false, message: "We couldn't add delivery. Please try again." }
  }
}

export type BillingInput = {
  same: boolean
  name: string
  gstin: string
  address_1: string
  city: string
  postal_code: string
  province: string
}

/**
 * Billing for the invoice (#175): the delivery address, or a separate one
 * with the name on the invoice and an optional GSTIN (checked again on the
 * server, which also checks the GSTIN's state matches).
 */
export async function saveBilling(input: BillingInput): Promise<CheckoutResult & { field?: string }> {
  const headers = await getAuthHeaders()
  const cartId = await getCartId()
  if (!cartId) return { ok: false, message: "Your bag has expired. Please go back to your bag." }
  try {
    const { cart } = await sdk.client.fetch<{ cart: { shipping_address?: Record<string, string | null> | null } }>(`/store/carts/${cartId}`, {
      query: { fields: "shipping_address.*" },
      headers,
      cache: "no-store",
    })
    const ship = cart.shipping_address
    if (!ship?.address_1) return { ok: false, message: "Add a delivery address first." }
    const billing = input.same
      ? {
          first_name: ship.first_name ?? "",
          last_name: ship.last_name ?? "",
          phone: ship.phone ?? "",
          address_1: ship.address_1 ?? "",
          address_2: ship.address_2 ?? "",
          city: ship.city ?? "",
          province: ship.province ?? "",
          postal_code: ship.postal_code ?? "",
          country_code: "in",
          company: "",
          metadata: { gstin: null },
        }
      : {
          first_name: input.name.trim().slice(0, 60),
          last_name: "",
          company: input.name.trim().slice(0, 120),
          phone: ship.phone ?? "",
          address_1: input.address_1.trim().slice(0, 200),
          address_2: "",
          city: input.city.trim().slice(0, 60),
          province: input.province,
          postal_code: input.postal_code.trim(),
          country_code: "in",
          metadata: { gstin: input.gstin.trim() ? input.gstin.replace(/\s/g, "").toUpperCase() : null },
        }
    await sdk.store.cart.update(cartId, { billing_address: billing }, {}, headers)
    await refreshCart()
    return { ok: true }
  } catch (e) {
    const m = e instanceof Error ? e.message : ""
    if (/GSTIN/i.test(m)) return { ok: false, message: m, field: "gstin" }
    if (/PIN code/i.test(m)) return { ok: false, message: m, field: "postal_code" }
    if (/state/i.test(m)) return { ok: false, message: m, field: "province" }
    return { ok: false, message: "We couldn't save the billing address. Please check it and try again." }
  }
}

/** The GSTIN saved on the bag's billing address (Medusa's cart routes never return address metadata). */
export async function bagBillingGstin(cartId: string): Promise<string | null> {
  const headers = await getAuthHeaders()
  if (!("authorization" in headers) || !/^cart_[A-Za-z0-9]{1,60}$/.test(cartId)) return null
  try {
    const { billing } = await sdk.client.fetch<{ billing: { gstin: string | null } }>(`/store/v1/carts/${cartId}/billing`, { headers, cache: "no-store" })
    return billing.gstin
  } catch {
    return null
  }
}

const RAZORPAY = "pp_razorpay_razorpay"
const MANUAL = "pp_system_default"

/** Cash on delivery for this bag (#89, API GET /store/v1/carts/:id/cod). */
export type CodOption = {
  available: boolean
  selected: boolean
  fee: number
  max_order_total: number
  total_with_fee: number
  reasons: { code: string; message: string }[]
  blocking_items: { line_item_id: string; title: string }[]
}

export async function getCodOption(cartId: string): Promise<CodOption | null> {
  const headers = await getAuthHeaders()
  if (!("authorization" in headers) || !/^cart_[A-Za-z0-9]{1,60}$/.test(cartId)) return null
  try {
    const { cod } = await sdk.client.fetch<{ cod: CodOption }>(`/store/v1/carts/${cartId}/cod`, { headers, cache: "no-store" })
    return cod
  } catch {
    return null
  }
}

/**
 * Cash on delivery or online (#89): COD puts the bag on COD (the backend adds
 * the fee to delivery and makes the COD payment session, only if the bag
 * allows it); online takes the fee off again.
 */
export async function choosePaymentMethod(method: "cod" | "online"): Promise<CheckoutResult & { total?: number }> {
  const headers = await getAuthHeaders()
  const cartId = await getCartId()
  if (!cartId) return { ok: false, message: "Your bag has expired. Please go back to your bag." }
  try {
    const r = await sdk.client.fetch<{ total: number }>(`/store/v1/carts/${cartId}/payment-method`, { method: "POST", body: { method }, headers, cache: "no-store" })
    await refreshCart()
    return { ok: true, total: r.total }
  } catch (e) {
    await refreshCart()
    const m = e instanceof Error ? e.message : ""
    const coupon = couponMessage(e)
    if (coupon) return { ok: false, message: coupon }
    // The backend's reasons are written for shoppers (src/lib/cod.ts); anything else gets a plain message.
    if (/cash on delivery|Not available for|Choose delivery first|Sign in/i.test(m) && m.length < 300) return { ok: false, message: m }
    return { ok: false, message: method === "cod" ? "We couldn't set cash on delivery. Please try again." : "We couldn't switch to online payment. Please try again." }
  }
}

export type PaymentStart =
  | { ok: true; kind: "razorpay"; razorpay_order_id: string; key_id: string; amount: number; currency: string }
  | { ok: true; kind: "test" }
  | { ok: false; message: string; placed_order_id?: string }

/**
 * "Pay" (#176): makes sure the bag has a payment session with the chosen
 * provider for its current total and returns what Razorpay's window needs.
 * Razorpay's order is created by our backend provider, never in the browser.
 */
type SessionRow = { provider_id?: string; data?: Record<string, unknown> } | null

export async function startPayment(kind: "razorpay" | "test"): Promise<PaymentStart> {
  const headers = await getAuthHeaders()
  const cartId = await getCartId()
  if (!cartId) return { ok: false, message: "Your bag has expired. Please go back to your bag." }
  const provider = kind === "razorpay" ? RAZORPAY : MANUAL
  try {
    const load = () =>
      sdk.client.fetch<{ cart: HttpTypes.StoreCart }>(`/store/carts/${cartId}`, {
        query: { fields: "id,completed_at,total,currency_code,region_id,metadata,*payment_collection,*payment_collection.payment_sessions" },
        headers,
        cache: "no-store",
      })
    let { cart } = await load()
    // The order was placed without this page (Razorpay's webhook, or another tab): never start a second payment.
    if ((cart as { completed_at?: unknown }).completed_at) {
      const placed = await placeMyOrder()
      return { ok: false, message: "Your order has already been placed. You'll find it under Account → Orders.", ...(placed.ok ? { placed_order_id: placed.order_id } : {}) }
    }
    // Paying online takes the bag off cash on delivery first, so the COD fee isn't charged (#89).
    if ((cart.metadata as Record<string, unknown> | null | undefined)?.sbm_payment === "cod") {
      const off = await choosePaymentMethod("online")
      if (!off.ok) return { ok: false, message: off.message }
      ;({ cart } = await load())
    }
    if (!cart.region_id) return { ok: false, message: "Your bag has expired. Please go back to your bag." }
    // Pressing Pay again (e.g. the first window paid but the page didn't confirm) must reuse the
    // Razorpay order already made for this total: a new session would delete the one holding the
    // payment, leaving it with no order to match.
    const existing = ((cart.payment_collection?.payment_sessions ?? []) as SessionRow[]).find((s) => s?.provider_id === RAZORPAY)
    const ed = (existing?.data ?? {}) as { razorpay_order_id?: string; key_id?: string; amount?: number; currency?: string }
    if (kind === "razorpay" && ed.razorpay_order_id && ed.key_id && Number(ed.amount) === Math.round(Number(cart.total) * 100)) {
      return { ok: true, kind: "razorpay", razorpay_order_id: String(ed.razorpay_order_id), key_id: String(ed.key_id), amount: Number(ed.amount), currency: String(ed.currency ?? "INR") }
    }
    await sdk.store.payment.initiatePaymentSession(cart, { provider_id: provider }, {}, headers)
    await refreshCart()
    if (kind === "test") return { ok: true, kind: "test" }
    const { cart: after } = await sdk.client.fetch<{ cart: { payment_collection?: { payment_sessions?: SessionRow[] } | null } }>(`/store/carts/${cartId}`, {
      query: { fields: "id,*payment_collection.payment_sessions" },
      headers,
      cache: "no-store",
    })
    const session = (after.payment_collection?.payment_sessions ?? []).find((s) => s?.provider_id === RAZORPAY)
    const d = (session?.data ?? {}) as { razorpay_order_id?: string; key_id?: string; amount?: number; currency?: string }
    if (!d.razorpay_order_id || !d.key_id) return { ok: false, message: "Online payment isn't available right now. Please try again shortly." }
    return { ok: true, kind: "razorpay", razorpay_order_id: String(d.razorpay_order_id), key_id: String(d.key_id), amount: Number(d.amount), currency: String(d.currency ?? "INR") }
  } catch (e) {
    const coupon = couponMessage(e)
    if (coupon) return { ok: false, message: coupon }
    const m = e instanceof Error ? e.message : ""
    // The bag has a new total to look at first (#271).
    const changed = /Your total has changed because of an earlier order you refused\.[^<>]{1,80}\./.exec(m)?.[0]
    if (changed) {
      await refreshCart()
      return { ok: false, message: changed }
    }
    if (/isn't available\. Please pay online/.test(m)) return { ok: false, message: "This payment method isn't available. Please pay online." }
    return { ok: false, message: "We couldn't start the payment. Please try again." }
  }
}

/**
 * The order a finished bag became, for the checkout page. Completing a bag
 * that already has its order places nothing: it only answers with that order.
 */
export async function orderOfFinishedBag(): Promise<string | null> {
  const cartId = await finishedBagId()
  if (!cartId) return null
  try {
    const r = await sdk.store.cart.complete(cartId, {}, await getAuthHeaders())
    return r.type === "order" ? r.order.id : null
  } catch {
    return null
  }
}

export type PlaceResult = { ok: true; order_id: string } | { ok: false; message: string; retry: boolean }

/**
 * Places the order once the payment is confirmed (#176). The backend checks
 * the payment with the provider itself; this never counts as proof. Safe to
 * call again: one order per bag (#42).
 */
export async function placeMyOrder(): Promise<PlaceResult> {
  const headers = await getAuthHeaders()
  const cartId = await getCartId()
  if (!cartId) return { ok: false, message: "Your bag has expired. If you paid, your order will appear under Account → Orders.", retry: false }
  try {
    const r = await sdk.store.cart.complete(cartId, {}, headers)
    if (r.type === "order") {
      revalidateTag(await getCacheTag("carts"), { expire: 0 })
      revalidateTag(await getCacheTag("orders"), { expire: 0 })
      await removeCartId()
      return { ok: true, order_id: r.order.id }
    }
    const m = (r as { error?: { message?: string } }).error?.message ?? ""
    if (/inventory|stock/i.test(m)) return { ok: false, message: "Something in your bag just sold out. If you paid, it will be refunded in full.", retry: false }
    return { ok: false, message: "We're still confirming your payment.", retry: true }
  } catch {
    return { ok: false, message: "We're still confirming your payment.", retry: true }
  }
}

export type ConfirmationPackage = {
  seller_name: string | null
  seller_city: string | null
  arrives_from: string | null
  arrives_to: string | null
  items: { title: string; variant: string | null; quantity: number; thumbnail: string | null }[]
}
export type Confirmation =
  | { status: "pending"; first_name: string | null }
  | { status: "placed"; number: string; first_name: string | null; placed_at: string; total: number; cod?: boolean; currency_code: string; packages: ConfirmationPackage[] }

/**
 * The "Order placed" page (#177, API GET /store/v1/orders/:id/confirmation):
 * "signed_out" when there is no session, null when it isn't this shopper's order.
 */
export async function getOrderConfirmation(orderId: string): Promise<Confirmation | "signed_out" | null> {
  const headers = await getAuthHeaders()
  if (!("authorization" in headers)) return "signed_out"
  if (!/^order_[A-Za-z0-9]{1,60}$/.test(orderId)) return null
  try {
    const { confirmation } = await sdk.client.fetch<{ confirmation: Confirmation }>(`/store/v1/orders/${orderId}/confirmation`, { headers, cache: "no-store" })
    return confirmation
  } catch {
    return null
  }
}
