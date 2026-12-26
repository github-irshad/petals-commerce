import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { CANCEL_REASON_LABEL } from "../lib/order-care/cancel"
import { groupNumber } from "../lib/order-group/number"
import { RETURN_STATUS_CHANGED } from "../lib/order-care/return-moves"
import { ORDER_GROUP_PLACED } from "../lib/order-group/run"
import { ORDER_CARE_MODULE } from "../modules/order-care"
import type OrderCareModuleService from "../modules/order-care/service"
import { ORDER_GROUP_MODULE } from "../modules/order-group"
import type OrderGroupModuleService from "../modules/order-group/service"
import { notifySellerWorkflow } from "../workflows/notify-seller"

type Data = { id?: string; checkout_order_id?: string; return_id?: string; status?: string }

/**
 * Tells sellers about their orders (#113), on the worker: a new order to
 * accept, once the checkout is split, and an order cancelled by someone else
 * (the shopper, our team, or not accepted in time), and a return waiting for
 * their answer (#127). Never any shopper details.
 */
export default async function sellerOrderNotifications({ event, container }: SubscriberArgs<Data>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  try {
    if (event.name === ORDER_GROUP_PLACED) {
      if (!event.data.checkout_order_id) return
      const [group] = await groups.listOrderGroups({ checkout_order_id: event.data.checkout_order_id }, { relations: ["allocations"] })
      if (!group) return
      const terms = await groups.listOrderTerms({ order_group_id: group.id }, { select: ["order_id", "accept_by"] })
      for (const a of group.allocations) {
        if (!a.seller_id) continue
        try {
          await notifySellerWorkflow(container).run({
            input: {
              seller_id: a.seller_id,
              template: "seller-new-order",
              data: { order_number: groupNumber(group.display_id), accept_by: terms.find((t) => t.order_id === a.order_id)?.accept_by ?? null },
              key: `new-order:${a.order_id}`,
            },
          })
        } catch (e) {
          // One seller's failure never stops the others hearing about theirs.
          logger.error(`seller-order-notifications: new order ${a.order_id}: ${(e as Error).message}`)
        }
      }
      return
    }
    if (event.name === RETURN_STATUS_CHANGED) {
      if (event.data.status !== "requested" || !event.data.return_id) return
      const [r] = await (container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService).listReturnRequests({ id: event.data.return_id }, { select: ["id", "order_id", "seller_id", "reply_by"], take: 1 })
      if (!r?.seller_id) return
      const [a] = await groups.listPaymentAllocations({ order_id: r.order_id }, { relations: ["order_group"] })
      await notifySellerWorkflow(container).run({
        input: { seller_id: r.seller_id, template: "seller-return-request", data: { order_number: groupNumber(a?.order_group?.display_id), reply_by: r.reply_by, return_id: r.id }, key: `return-request:${r.id}` },
      })
      return
    }
    if (!event.data.id) return
    const [allocation] = await groups.listPaymentAllocations({ order_id: event.data.id }, { relations: ["order_group"] })
    if (!allocation?.seller_id) return
    const care = container.resolve(ORDER_CARE_MODULE) as OrderCareModuleService
    const [cancelled] = await care.listPackageCancellations({ order_id: allocation.order_id, status: "cancelled" }, { take: 1 })
    // Sellers know about the ones they declined themselves.
    if (!cancelled || cancelled.requested_by === "seller") return
    await notifySellerWorkflow(container).run({
      input: {
        seller_id: allocation.seller_id,
        template: "seller-order-cancelled",
        data: {
          order_number: groupNumber(allocation.order_group.display_id),
          not_accepted: cancelled.requested_by === "system",
          reason: cancelled.requested_by === "shopper" ? CANCEL_REASON_LABEL[cancelled.reason] ?? null : null,
        },
        key: `order-cancelled:${allocation.order_id}`,
      },
    })
  } catch (e) {
    logger.error(`seller-order-notifications ${event.name}: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = {
  event: [ORDER_GROUP_PLACED, "order.canceled", RETURN_STATUS_CHANGED],
}
