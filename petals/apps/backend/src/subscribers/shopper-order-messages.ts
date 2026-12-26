import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ORDER_GROUP_PLACED } from "../lib/order-group/run"
import { RETURN_STATUS_CHANGED } from "../lib/order-care/return-moves"
import { PACKAGE_SHIPMENT_EVENT } from "../workflows/record-shipment-event"
import { PACKAGE_TRACKING_MODULE } from "../modules/package-tracking"
import type PackageTrackingModuleService from "../modules/package-tracking/service"
import { sendOrderMessage } from "../lib/messages/order-messages"
import type { OrderMessageTemplate } from "../lib/messages/templates"
import { failureCode } from "../lib/messages/channels"

/**
 * Order updates by WhatsApp / SMS (#92), on the worker: placed (our group
 * event), each package's delivery events (#91), a package cancelled (#44),
 * and returns (#45). Once per event and record (the key). A step marked
 * "no notification" sends nothing. Errors are logged with a code only.
 */
type Data = {
  id?: string
  checkout_order_id?: string
  order_id?: string
  shipment_id?: string
  event_id?: string | null
  event?: string
  status?: string
  moved?: boolean
  return_id?: string
  no_notification?: boolean
}

const RETURN_TEMPLATE: Record<string, OrderMessageTemplate> = {
  requested: "return-requested",
  team_review: "return-requested",
  approved: "return-approved",
  pickup_scheduled: "return-pickup-scheduled",
  received: "return-received",
  refunded: "return-refunded",
}

export default async function shopperOrderMessages({ event, container }: SubscriberArgs<Data>) {
  const d = event.data ?? {}
  if (d.no_notification) return
  try {
    switch (event.name) {
      case ORDER_GROUP_PLACED:
        if (d.checkout_order_id) await sendOrderMessage(container, "order-placed", { checkout_order_id: d.checkout_order_id }, `order-placed:${d.checkout_order_id}`)
        return
      case "order.canceled":
        if (d.id) await sendOrderMessage(container, "order-cancelled", { package_order_id: d.id }, `order-cancelled:${d.id}`)
        return
      case PACKAGE_SHIPMENT_EVENT: {
        if (!d.order_id || !d.shipment_id) return
        const pkg = { package_order_id: d.order_id }
        const tracking = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
        const [s] = (await tracking.listPackageShipments({ id: d.shipment_id }, { take: 1 })) as unknown as Record<string, any>[]
        // What a seller typed for their own courier never goes out in our name (phishing): the message links to our order page.
        const ours = !!s && s.provider !== "self_ship"
        if (d.status === "shipped") await sendOrderMessage(container, "order-shipped", pkg, `order-shipped:${d.shipment_id}`, { courier: ours ? s.courier_name : null, tracking_url: ours ? s.tracking_url : null })
        else if (d.event === "out_for_delivery") await sendOrderMessage(container, "order-out-for-delivery", pkg, `order-out-for-delivery:${d.event_id ?? d.shipment_id}`)
        else if (d.event === "delivery_attempted") await sendOrderMessage(container, "order-delivery-failed", pkg, `order-delivery-failed:${d.event_id ?? d.shipment_id}`, { reason: s?.ndr_reason ?? null })
        else if (d.event === "delivered") await sendOrderMessage(container, "order-delivered", pkg, `order-delivered:${d.shipment_id}`)
        return
      }
      case RETURN_STATUS_CHANGED: {
        const template = d.status ? RETURN_TEMPLATE[d.status] : undefined
        // "Requested" once per return, even if it went through team review first.
        const key = template === "return-requested" ? `return-requested:${d.return_id}` : `${template}:${d.return_id}`
        if (template && d.return_id && d.order_id) await sendOrderMessage(container, template, { package_order_id: d.order_id }, key)
        return
      }
    }
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).error(`shopper-order-messages ${event.name}: failed (${failureCode(e)})`)
  }
}

export const config: SubscriberConfig = {
  event: [ORDER_GROUP_PLACED, "order.canceled", PACKAGE_SHIPMENT_EVENT, RETURN_STATUS_CHANGED],
}
