import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { notifyShopperOrder, orderOfFulfillment, type ShopperOrderEvent } from "../lib/notifications/shopper-orders"
import { ORDER_GROUP_PLACED } from "../lib/order-group/run"

/**
 * Order emails to the shopper (#46), on the worker. "Placed" waits for the
 * checkout to be grouped (our event), so the email has the shopper's order
 * number and every package. The rest follow Medusa's own events for each
 * package (seller order). A step marked "no notification" sends nothing.
 */
type Data = { id?: string; order_id?: string; return_id?: string; checkout_order_id?: string; no_notification?: boolean }

export default async function shopperOrderEmails({ event, container }: SubscriberArgs<Data>) {
  const d = event.data ?? {}
  if (d.no_notification) return
  try {
    switch (event.name) {
      case ORDER_GROUP_PLACED:
        if (d.checkout_order_id) await notifyShopperOrder(container, "placed", d.checkout_order_id)
        return
      case "order.canceled":
        if (d.id) await notifyShopperOrder(container, "cancelled", d.id)
        return
      case "shipment.created":
      case "delivery.created": {
        const orderId = d.id ? await orderOfFulfillment(container, d.id) : null
        const kind: ShopperOrderEvent = event.name === "shipment.created" ? "shipped" : "delivered"
        if (orderId) await notifyShopperOrder(container, kind, orderId, d.id)
        return
      }
      case "order.return_requested":
      case "order.return_received":
        if (d.order_id) await notifyShopperOrder(container, event.name === "order.return_requested" ? "return_requested" : "return_received", d.order_id, d.return_id ?? d.order_id)
        return
    }
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).error(`shopper-order-emails ${event.name}: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = {
  event: [ORDER_GROUP_PLACED, "order.canceled", "shipment.created", "delivery.created", "order.return_requested", "order.return_received"],
}
