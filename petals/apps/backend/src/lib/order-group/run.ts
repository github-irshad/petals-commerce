import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { placeOrderGroupWorkflow } from "../../workflows/place-order-group"

/** Groups (and splits) one placed order, if it came from a bag and isn't grouped yet. */
export async function groupPlacedOrder(container: MedusaContainer, orderId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "metadata", "cart.id"],
    filters: { id: orderId },
  })
  const order = data[0] as { id: string; metadata?: Record<string, unknown> | null; cart?: { id: string } | null } | undefined
  // Our own seller orders and checkout records carry this metadata; only bags are grouped.
  if (!order?.cart?.id || order.metadata?.sbm_order_group_id || order.metadata?.sbm_checkout) return false
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [existing] = await groups.listOrderGroups({ cart_id: order.cart.id }, { select: ["id"] })
  if (existing) return false
  await placeOrderGroupWorkflow(container).run({ input: { order_id: order.id, cart_id: order.cart.id } })
  return true
}

/**
 * Safety net: orders placed from a bag in the last 3 days that still have no
 * group (event lost, or the split failed and was undone) are grouped now.
 */
export async function groupUngroupedOrders(container: MedusaContainer, { minAgeMinutes = 2, lookbackDays = 3 } = {}) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const now = Date.now()
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "metadata", "cart.id"],
    filters: { created_at: { $gte: new Date(now - lookbackDays * 86_400_000), $lte: new Date(now - minAgeMinutes * 60_000) } },
    pagination: { take: 200, order: { created_at: "ASC" } },
  })
  const candidates = (data as { id: string; metadata?: Record<string, unknown> | null; cart?: { id: string } | null }[]).filter(
    (o) => o.cart?.id && !o.metadata?.sbm_order_group_id && !o.metadata?.sbm_checkout
  )
  if (!candidates.length) return 0
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const grouped = new Set((await groups.listOrderGroups({ cart_id: candidates.map((o) => o.cart!.id) }, { select: ["cart_id"] })).map((g) => g.cart_id))
  let done = 0
  for (const o of candidates.filter((c) => !grouped.has(c.cart!.id))) {
    try {
      await placeOrderGroupWorkflow(container).run({ input: { order_id: o.id, cart_id: o.cart!.id } })
      done++
    } catch (e) {
      container.resolve(ContainerRegistrationKeys.LOGGER).error(`Order split for ${o.id} failed: ${(e as Error).message}`)
    }
  }
  return done
}
