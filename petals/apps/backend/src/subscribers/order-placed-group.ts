import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { groupPlacedOrder } from "../lib/order-group/run"

/**
 * When Medusa places an order from a bag, group it and split it into one
 * order per seller (ADR-004, ADR-007). A failure is logged; the job
 * split-ungrouped-orders retries it.
 */
export default async function orderPlacedGroup({ event, container }: SubscriberArgs<{ id: string }>) {
  try {
    await groupPlacedOrder(container, event.data.id)
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).error(`order-placed-group ${event.data.id}: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = { event: "order.placed" }
