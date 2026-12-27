import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { ORDER_GROUP_MODULE } from "../../../../../../modules/order-group"
import type OrderGroupModuleService from "../../../../../../modules/order-group/service"
import { groupNumber } from "../../../../../../lib/order-group/number"

/**
 * GET /store/v1/orders/:id/confirmation (#177): what the "Order placed" page
 * shows for the order Medusa placed from the bag: the shopper's order number
 * (SBM-1001), each seller package with its items and expected delivery, and
 * the total. Signed-in shoppers only, for their own order; anything else is
 * 404. Right after placing, the order may not be fully grouped yet
 * (ADR-007): then `status` is "pending" and the page asks again.
 */
type Row = Record<string, any>

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const me = req.auth_context?.actor_type === "customer" ? req.auth_context.actor_id : null
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "customer_id", "created_at", "shipping_address.first_name"],
    filters: { id: req.params.id },
  })
  const order = data[0] as Row | undefined
  if (!me || !order || order.customer_id !== me) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found.")

  const groups = req.scope.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [group] = await groups.listOrderGroups({ checkout_order_id: order.id, customer_id: me }, { relations: ["allocations"] })
  const terms = group ? await groups.listOrderTerms({ order_group_id: group.id }, { select: ["order_id", "arrives_from", "arrives_to", "cod"] }) : []
  // The group is saved first, then its packages, then their terms: until all are there, half an order would show.
  if (!group?.allocations.length || terms.length < group.allocations.length) {
    res.json({ confirmation: { status: "pending", first_name: order.shipping_address?.first_name ?? null } })
    return
  }

  const orderIds = group.allocations.map((a) => a.order_id)
  const { data: sellerOrders } = await query.graph({
    entity: "order",
    fields: ["id", "total", "seller.display_name", "seller.city", "items.id", "items.title", "items.product_title", "items.variant_title", "items.quantity", "items.thumbnail"],
    filters: { id: orderIds },
  })
  const termsOf = new Map(terms.map((t) => [t.order_id, t]))
  const byId = new Map((sellerOrders as Row[]).map((o) => [o.id, o]))

  res.json({
    confirmation: {
      status: "placed",
      number: groupNumber(group.display_id),
      first_name: order.shipping_address?.first_name ?? null,
      placed_at: order.created_at,
      total: Number(group.total),
      // Cash on delivery (#89): nothing paid yet; each package is paid for when it arrives.
      cod: terms.some((t) => t.cod),
      currency_code: group.currency_code,
      packages: orderIds
        .map((id) => byId.get(id))
        .filter((o): o is Row => !!o)
        .map((o) => ({
          seller_name: o.seller?.display_name ?? null,
          seller_city: o.seller?.city ?? null,
          arrives_from: termsOf.get(o.id)?.arrives_from ?? null,
          arrives_to: termsOf.get(o.id)?.arrives_to ?? null,
          items: (o.items ?? []).map((i: Row) => ({
            title: i.product_title ?? i.title,
            variant: i.variant_title ?? null,
            quantity: Number(i.quantity),
            thumbnail: i.thumbnail ?? null,
          })),
        })),
    },
  })
}
