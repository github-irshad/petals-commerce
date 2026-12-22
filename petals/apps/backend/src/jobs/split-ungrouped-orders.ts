import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { groupUngroupedOrders } from "../lib/order-group/run"

/** Every 10 minutes: placed orders still without an order group get grouped and split (ADR-007 safety net). */
export default async function splitUngroupedOrders(container: MedusaContainer) {
  const n = await groupUngroupedOrders(container)
  if (n) container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Order split: grouped ${n} order(s) the order.placed event missed.`)
}

export const config = { name: "split-ungrouped-orders", schedule: "*/10 * * * *" }
