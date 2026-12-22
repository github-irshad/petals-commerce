import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { groupNumber } from "../order-group/number"
import type { SellerTemplate } from "./templates"

/*
 * Order emails to the shopper (#46): placed, shipped, delivered, cancelled,
 * return requested and return received. Sent by subscribers on the worker,
 * in the background, never during the request.
 *
 * - Only to the shopper's CONFIRMED email (customer.email, set by email
 *   verification #34). The email typed at checkout may be someone else's,
 *   so it is never used. No confirmed email: nothing is sent (SMS and
 *   WhatsApp order updates come with #92).
 * - Once per event: the idempotency key names the event and the record, so
 *   a redelivered event sends nothing new.
 * - What the email shows is our own data, escaped in the template.
 */

export type ShopperOrderEvent = "placed" | "shipped" | "delivered" | "cancelled" | "return_requested" | "return_received"

const TEMPLATE: Record<ShopperOrderEvent, SellerTemplate> = {
  placed: "shopper-order-placed",
  shipped: "shopper-order-shipped",
  delivered: "shopper-order-delivered",
  cancelled: "shopper-order-cancelled",
  return_requested: "shopper-return-requested",
  return_received: "shopper-return-received",
}

type Row = Record<string, any>

/**
 * `orderId` is a seller order (one package) or, for "placed", the order
 * Medusa placed from the bag. `key` makes the send unique (e.g. the
 * fulfilment or return id).
 */
export async function notifyShopperOrder(container: MedusaContainer, event: ShopperOrderEvent, orderId: string, key: string = orderId) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService

  // The checkout this order belongs to: its own group (placed) or the group holding it as a package.
  const [byCheckout] = await groups.listOrderGroups({ checkout_order_id: orderId }, { relations: ["allocations"] })
  let group = byCheckout
  if (!group) {
    const [allocation] = await groups.listPaymentAllocations({ order_id: orderId }, { select: ["order_group_id"] })
    if (allocation) [group] = await groups.listOrderGroups({ id: allocation.order_group_id }, { relations: ["allocations"] })
  }
  if (!group?.customer_id) return { sent: false, reason: "no_group" as const }

  const { data: customers } = await query.graph({ entity: "customer", fields: ["id", "email", "first_name", "has_account"], filters: { id: group.customer_id } })
  const customer = customers[0] as Row | undefined
  // Accounts only: a guest customer's email is just what was typed on the bag, never confirmed.
  const email = customer?.has_account === true && typeof customer.email === "string" && customer.email.includes("@") ? customer.email : null
  if (!email) return { sent: false, reason: "no_confirmed_email" as const }

  const packageIds = event === "placed" ? group.allocations.map((a) => a.order_id) : [orderId]
  const { data: orders } = await query.graph({ entity: "order", fields: ["id", "seller.display_name", "items.title", "items.product_title", "items.quantity"], filters: { id: packageIds } })
  const terms = await groups.listOrderTerms({ order_id: packageIds }, { select: ["order_id", "arrives_to", "cod"] })
  const termsOf = new Map(terms.map((t) => [t.order_id, t]))
  const packages = (orders as Row[]).map((o) => ({
    seller: (o.seller?.display_name as string | undefined) ?? null,
    items: ((o.items ?? []) as Row[]).map((i) => `${i.product_title ?? i.title}${Number(i.quantity) > 1 ? ` × ${i.quantity}` : ""}`),
    arrives_to: termsOf.get(o.id)?.arrives_to ?? null,
  }))

  const notifications = container.resolve(Modules.NOTIFICATION)
  try {
    await notifications.createNotifications({
      to: email,
      channel: "email",
      template: TEMPLATE[event],
      data: {
        first_name: customer?.first_name ?? null,
        order_number: groupNumber(group.display_id),
        order_id: group.checkout_order_id,
        total: Number(group.total),
        cod: terms.some((t) => t.cod),
        packages,
      },
      resource_id: group.id,
      resource_type: "order_group",
      receiver_id: group.customer_id,
      trigger_type: TEMPLATE[event],
      idempotency_key: `shopper-order:${event}:${key}`,
    })
    return { sent: true as const }
  } catch (e) {
    logger.warn(`Order email ${event} for ${orderId} failed: ${(e as Error).message}`)
    return { sent: false, reason: "failed" as const }
  }
}

/** The order a fulfilment belongs to. */
export async function orderOfFulfillment(container: MedusaContainer, fulfillmentId: string): Promise<string | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order_fulfillment", fields: ["order_id"], filters: { fulfillment_id: fulfillmentId } })
  return (data[0] as { order_id?: string } | undefined)?.order_id ?? null
}
