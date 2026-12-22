import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { placeOrderGroupWorkflow } from "../../workflows/place-order-group"

/** Emitted once a checkout is grouped (data: checkout_order_id); the order-placed email listens (#46). */
export const ORDER_GROUP_PLACED = "sbm.order_group.placed"

async function announce(container: MedusaContainer, checkoutOrderId: string) {
  try {
    await container.resolve(Modules.EVENT_BUS).emit({ name: ORDER_GROUP_PLACED, data: { checkout_order_id: checkoutOrderId } })
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Couldn't announce order group for ${checkoutOrderId}: ${(e as Error).message}`)
  }
}

/** Groups (and splits) one placed order, if it came from a bag and isn't grouped yet. */
export async function groupPlacedOrder(container: MedusaContainer, orderId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "cart.id"],
    filters: { id: orderId },
  })
  const order = data[0] as { id: string; cart?: { id: string } | null } | undefined
  // Only orders placed from a bag (seller orders we create have no cart); never trust metadata,
  // which shoppers can set on their bag.
  if (!order?.cart?.id) return false
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [existing] = await groups.listOrderGroups({ cart_id: order.cart.id }, { select: ["id"] })
  if (existing) return false
  const { result } = await placeOrderGroupWorkflow(container).run({ input: { order_id: order.id, cart_id: order.cart.id } })
  if (result) await announce(container, order.id)
  return !!result
}

/**
 * Safety net: pending orders placed from a bag in the last 3 days that still
 * have no group (event lost, or the split failed and was undone) are grouped
 * now.
 */
export async function groupUngroupedOrders(container: MedusaContainer, { minAgeMinutes = 2, lookbackDays = 3, pageSize = 200, maxPages = 20 } = {}) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const now = Date.now()
  let done = 0
  // Every page of the window, so older grouped orders can't crowd out newer missed ones.
  for (let page = 0; page < maxPages; page++) {
    const { data } = await query.graph({
      entity: "order",
      fields: ["id", "cart.id"],
      // Only orders still waiting: never re-split one that was cancelled, completed or archived.
      filters: { status: "pending", created_at: { $gte: new Date(now - lookbackDays * 86_400_000), $lte: new Date(now - minAgeMinutes * 60_000) } },
      pagination: { skip: page * pageSize, take: pageSize, order: { created_at: "ASC" } },
    })
    const rows = data as { id: string; cart?: { id: string } | null }[]
    const candidates = rows.filter((o) => o.cart?.id)
    if (candidates.length) {
      const grouped = new Set((await groups.listOrderGroups({ cart_id: candidates.map((o) => o.cart!.id) }, { select: ["cart_id"] })).map((g) => g.cart_id))
      for (const o of candidates.filter((c) => !grouped.has(c.cart!.id))) {
        try {
          const { result } = await placeOrderGroupWorkflow(container).run({ input: { order_id: o.id, cart_id: o.cart!.id } })
          if (result) {
            done++
            await announce(container, o.id)
          }
        } catch (e) {
          logger.error(`Order split for ${o.id} failed: ${(e as Error).message}`)
        }
      }
    }
    if (rows.length < pageSize) break
  }
  return done
}
