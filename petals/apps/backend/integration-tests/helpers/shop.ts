import { ContainerRegistrationKeys, generateJwtToken, Modules, ProductStatus } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { createInventoryLevelsWorkflow, createOrderFulfillmentWorkflow, createOrderShipmentWorkflow, createProductsWorkflow, markOrderFulfillmentAsDeliveredWorkflow } from "@medusajs/medusa/core-flows"
import regionIndiaGst from "../../src/migration-scripts/region-india-gst"
import regionIndiaRazorpay from "../../src/migration-scripts/region-india-razorpay"
import regionIndiaPaymentCod from "../../src/migration-scripts/region-india-payment-cod"
import salesChannelSbm from "../../src/migration-scripts/sales-channel-sbm"
import sbmBrandConfig from "../../src/migration-scripts/sbm-brand-config"
import sbmCodRules from "../../src/migration-scripts/sbm-cod-rules"
import sbmDeliveryRules from "../../src/migration-scripts/sbm-delivery-rules"
import sbmDeliveryOption from "../../src/migration-scripts/sbm-delivery-option"
import { BRAND_CONFIG_MODULE } from "../../src/modules/brand-config"
import { SELLER_ACTOR } from "../../src/lib/seller-context"
import { SELLER_MODULE } from "../../src/modules/seller"
import { ORDER_GROUP_MODULE } from "../../src/modules/order-group"
import { SBM_BRAND_CONFIG } from "../../src/lib/sbm-channel"
import { RAZORPAY_PROVIDER_ID } from "../../src/lib/payment-providers"
import { pay } from "./razorpay-stub"

/*
 * A small shop for order-care tests (#44, #45): two sellers in different
 * states, a few products, online (Razorpay stub) or COD checkout, and the
 * fulfilment steps the team moves in admin.
 */

type Row = Record<string, any>
type Api = { get: (url: string, cfg?: any) => Promise<any>; post: (url: string, body?: any, cfg?: any) => Promise<any> }
export type Who = { headers: Record<string, string> }

export async function setUpShop(container: MedusaContainer, products: [seller: "blr" | "kochi", title: string, price: number, extra?: Row][]) {
  await regionIndiaGst({ container })
  await regionIndiaRazorpay({ container } as never)
  await regionIndiaPaymentCod({ container })
  await salesChannelSbm({ container } as never)
  await sbmBrandConfig({ container } as never)
  await sbmCodRules({ container } as never)
  await sbmDeliveryRules({ container } as never)
  await sbmDeliveryOption({ container } as never)
  const brands = container.resolve(BRAND_CONFIG_MODULE) as any
  const [b] = await brands.listBrandConfigs({ handle: SBM_BRAND_CONFIG.handle })
  await brands.updateBrandConfigs({ id: b.id, cod_enabled: true })
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const regionId = (await query.graph({ entity: "region", fields: ["id"], filters: { name: "India" } })).data[0].id as string
  const { data: keys } = await query.graph({ entity: "api_key", fields: ["token", "sales_channels.id", "sales_channels.brand_config.id"], filters: { type: "publishable" } })
  const sbmKey = keys.find((k) => k.sales_channels?.some((sc) => (sc as { brand_config?: unknown } | null)?.brand_config))!
  const store: Who = { headers: { "x-publishable-api-key": sbmKey.token } }
  const channel = sbmKey.sales_channels!.find((sc) => (sc as { brand_config?: unknown } | null)?.brand_config)!.id
  const sellerModule = container.resolve(SELLER_MODULE) as any
  const mk = async (handle: string, state: string, pincode: string) => {
    const s = await sellerModule.createSellers({ handle, display_name: handle, status: "approved", city: "Kochi", state })
    await sellerModule.createSellerAddresses({ seller_id: s.id, type: "pickup", contact_name: "A", phone: "+919800000000", address_1: "1 Road", city: "x", state, pincode })
    return s.id as string
  }
  const sellers = { blr: await mk("blr-looms", "KA", "560001"), kochi: await mk("kochi-craft", "KL", "682001") }
  const { data: loc } = await query.graph({ entity: "stock_location", fields: ["id"], filters: { name: "Selected by Mike – India" } })
  const variants: Record<string, string> = {}
  const productIds: Record<string, string> = {}
  const inventory: Record<string, string> = {}
  for (const [seller, title, price, extra] of products) {
    const { result } = await createProductsWorkflow(container).run({
      input: {
        additional_data: { seller_id: sellers[seller] },
        products: [{ title, status: ProductStatus.PUBLISHED, ...(extra ?? {}), options: [{ title: "Size", values: ["Free"] }], variants: [{ title: "Free", options: { Size: "Free" }, weight: 400, manage_inventory: true, prices: [{ currency_code: "inr", amount: price }] }], sales_channels: [{ id: channel }] }],
      },
    })
    variants[title] = result[0].variants[0].id
    productIds[title] = result[0].id
    const { data: inv } = await query.graph({ entity: "product_variant", fields: ["inventory_items.inventory_item_id"], filters: { id: variants[title] } })
    inventory[title] = inv[0].inventory_items![0]!.inventory_item_id
    await createInventoryLevelsWorkflow(container).run({ input: { inventory_levels: [{ inventory_item_id: inventory[title], location_id: loc[0].id, stocked_quantity: 10 }] } })
  }
  return { regionId, store, sellers, variants, productIds, inventory, locationId: loc[0].id as string }
}

export async function adminHeaders(container: MedusaContainer): Promise<Who> {
  const user = await container.resolve(Modules.USER).createUsers({ email: `mike-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local` })
  const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: user.email }] })
  const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  return { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: "user", auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret as string, expiresIn: "1h" })}` } }
}

export function shopper(api: Api, store: Who, codes: string[]) {
  const as = (token: string): Who => ({ headers: { ...store.headers, authorization: `Bearer ${token}` } })
  return async function signUp(phone: string) {
    await api.post("/store/v1/auth/otp/send", { phone }, store)
    const v = await api.post("/store/v1/auth/otp/verify", { phone, code: codes.at(-1) }, store)
    return as((await api.post("/store/v1/auth/otp/signup", { ticket: v.data.signup_ticket, full_name: "Asha K", adult: true, privacy_consent: true }, store)).data.token as string)
  }
}

/** Places an order paid online (Razorpay stub, captured) or by COD; waits for the split. */
export async function placeOrder(api: Api, container: MedusaContainer, shop: { regionId: string; variants: Record<string, string> }, lines: string[], who: Who, method: "online" | "cod" = "online", coupons: string[] = []) {
  const { data } = await api.post("/store/carts", { region_id: shop.regionId, email: "asha@example.com" }, who)
  const cartId = data.cart.id as string
  for (const v of lines) await api.post(`/store/carts/${cartId}/line-items`, { variant_id: shop.variants[v], quantity: 1 }, who)
  if (coupons.length) await api.post(`/store/carts/${cartId}/promotions`, { promo_codes: coupons }, who)
  await api.post(`/store/carts/${cartId}`, { shipping_address: { first_name: "Asha", last_name: "K", address_1: "2 Church St", city: "Bengaluru", province: "in-ka", postal_code: "560034", country_code: "in", phone: "9800000000" } }, who)
  const { data: opts } = await api.get(`/store/shipping-options?cart_id=${cartId}`, who)
  await api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: opts.shipping_options[0].id }, who)
  if (method === "cod") {
    await api.post(`/store/v1/carts/${cartId}/payment-method`, { method: "cod" }, who)
  } else {
    const { data: pc } = await api.post("/store/payment-collections", { cart_id: cartId }, who)
    const { data: withSession } = await api.post(`/store/payment-collections/${pc.payment_collection.id}/payment-sessions`, { provider_id: RAZORPAY_PROVIDER_ID }, who)
    pay(withSession.payment_collection.payment_sessions[0].data.razorpay_order_id, "captured")
  }
  const { data: done } = await api.post(`/store/carts/${cartId}/complete`, {}, who)
  if (done.type !== "order") throw new Error(`not placed: ${JSON.stringify(done).slice(0, 300)}`)
  const groups = container.resolve(ORDER_GROUP_MODULE) as any
  // Wait for the whole split, not just the group row: order terms are written last, after the seller links.
  for (let i = 0; i < 80; i++) {
    const [g] = await groups.listOrderGroups({ cart_id: cartId }, { relations: ["allocations"] })
    if (g && g.allocations.length) {
      const terms = await groups.listOrderTerms({ order_group_id: g.id }, { select: ["id"] })
      if (terms.length >= g.allocations.length) return { orderId: done.order.id as string, group: g as { id: string; allocations: { order_id: string; amount: unknown; seller_id: string | null }[] }, cartId }
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error("order group not fully placed")
}

const itemsOf = async (container: MedusaContainer, orderId: string) => {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "items.id", "items.quantity"], filters: { id: orderId } })
  return ((data[0] as Row).items as Row[]).map((i) => ({ id: i.id as string, quantity: Number(i.quantity) }))
}

/** The team moves a package along in admin: packed → shipped → delivered. */
export async function pack(container: MedusaContainer, orderId: string) {
  const { result } = await createOrderFulfillmentWorkflow(container).run({ input: { order_id: orderId, items: await itemsOf(container, orderId) } })
  return result.id as string
}
export async function ship(container: MedusaContainer, orderId: string, fulfillmentId: string) {
  await createOrderShipmentWorkflow(container).run({ input: { order_id: orderId, fulfillment_id: fulfillmentId, items: await itemsOf(container, orderId), labels: [{ tracking_number: "AWB1", tracking_url: "https://track.example.com/AWB1", label_url: "https://track.example.com/l" }] } })
}
export async function deliver(container: MedusaContainer, orderId: string) {
  const f = await pack(container, orderId)
  await ship(container, orderId, f)
  await markOrderFulfillmentAsDeliveredWorkflow(container).run({ input: { orderId, fulfillmentId: f } })
  return f
}

/**
 * True once the whole split is written: the group's packages (allocations, from the
 * same fetch) and an order terms row for each (terms are written last).
 */
export async function groupReady(groups: any, g: { id: string; allocations?: unknown[] } | undefined): Promise<boolean> {
  if (!g?.allocations?.length) return false
  const terms = await groups.listOrderTerms({ order_group_id: g.id }, { select: ["id"] })
  return terms.length >= g.allocations.length
}

/** A seller user of this seller, signed in as its owner. */
export async function sellerLogin(container: MedusaContainer, sellerId: string, email: string): Promise<Who> {
  const user = await (container.resolve(SELLER_MODULE) as any).createSellerUsers({ email, phone: "9847012345", seller_id: sellerId, status: "active", email_verified_at: new Date(), role: "owner" })
  const identity = await container.resolve(Modules.AUTH).createAuthIdentities({ provider_identities: [{ provider: "emailpass", entity_id: email }] })
  const { projectConfig } = container.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
  return { headers: { authorization: `Bearer ${generateJwtToken({ actor_id: user.id, actor_type: SELLER_ACTOR, auth_identity_id: identity.id, app_metadata: {} }, { secret: projectConfig.http.jwtSecret as string, expiresIn: "1h" })}` } }
}
