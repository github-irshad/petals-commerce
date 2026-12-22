import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { SELLER_MODULE } from "../../modules/seller"
import { cartDeliveryQuote } from "../delivery/cart"
import { sellerStatesForProducts } from "../gst-origin"
import { allocate, groupLinesBySeller, sellerShippingTaxLines, shareOut } from "./split"

/*
 * The seller-order split (ADR-004, ADR-007), run inside Medusa's cart
 * completion through the orderCreated hook, so Place order, the payment
 * webhook and the payment check job all end the same way. Returns what the
 * compensation needs to undo it.
 */

type Row = Record<string, any>
type LinkDef = Record<string, Record<string, string>>

export type PlacedGroup = {
  group_id: string
  seller_order_ids: string[]
  links: LinkDef[]
  checkout_order: { id: string; status: string; metadata: Record<string, unknown> | null } | null
  moved_reservations: { from: string[]; to: string[] } | null
}

const ORDER_FIELDS = [
  "id",
  "status",
  "customer_id",
  "region_id",
  "sales_channel_id",
  "email",
  "currency_code",
  "locale",
  "total",
  "metadata",
  "shipping_address.*",
  "billing_address.*",
  "items.*",
  "items.tax_lines.*",
  "items.adjustments.*",
  "shipping_methods.*",
  "shipping_methods.tax_lines.*",
  "shipping_methods.adjustments.*",
]

const strip = (a: Row | null | undefined) => {
  if (!a) return undefined
  const { id: _i, created_at: _c, updated_at: _u, deleted_at: _d, customer_id: _cu, ...rest } = a
  return rest
}

const taxLine = (t: Row) => ({ code: t.code, rate: Number(t.rate), description: t.description ?? null, tax_rate_id: t.tax_rate_id ?? null, provider_id: t.provider_id ?? null })
const adjustment = (a: Row) => ({ code: a.code ?? null, amount: Number(a.amount), description: a.description ?? null, promotion_id: a.promotion_id ?? null, provider_id: a.provider_id ?? null })

/** The line exactly as the bag priced and taxed it (no re-pricing). */
function copyLine(i: Row) {
  return {
    title: i.title,
    subtitle: i.subtitle ?? null,
    thumbnail: i.thumbnail ?? null,
    variant_id: i.variant_id ?? null,
    product_id: i.product_id ?? null,
    product_title: i.product_title ?? null,
    product_description: i.product_description ?? null,
    product_subtitle: i.product_subtitle ?? null,
    product_type: i.product_type ?? null,
    product_type_id: i.product_type_id ?? null,
    product_collection: i.product_collection ?? null,
    product_handle: i.product_handle ?? null,
    variant_sku: i.variant_sku ?? null,
    variant_barcode: i.variant_barcode ?? null,
    variant_title: i.variant_title ?? null,
    variant_option_values: i.variant_option_values ?? null,
    requires_shipping: i.requires_shipping ?? true,
    is_discountable: i.is_discountable ?? true,
    is_giftcard: i.is_giftcard ?? false,
    is_tax_inclusive: i.is_tax_inclusive ?? false,
    is_custom_price: i.is_custom_price ?? false,
    compare_at_unit_price: i.compare_at_unit_price ?? null,
    unit_price: Number(i.unit_price),
    quantity: Number(i.quantity),
    metadata: { ...(i.metadata ?? {}), sbm_checkout_line_item_id: i.id },
    tax_lines: (i.tax_lines ?? []).map(taxLine),
    adjustments: (i.adjustments ?? []).map(adjustment),
  }
}

export async function placeOrderGroup(container: MedusaContainer, orderId: string, cartId: string): Promise<PlacedGroup | null> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const link = container.resolve(ContainerRegistrationKeys.LINK)

  // Once per bag (Medusa already places one order per cart; this guards retries).
  const [existing] = await groups.listOrderGroups({ cart_id: cartId }, { select: ["id"] })
  if (existing) return null

  const { data } = await query.graph({ entity: "order", fields: ORDER_FIELDS, filters: { id: orderId } })
  const order = data[0] as Row | undefined
  if (!order) return null
  const items: Row[] = order.items ?? []
  const states = await sellerStatesForProducts(container, items.map((i) => i.product_id))
  const sellerGroups = groupLinesBySeller(items as (Row & { id: string })[], (pid) => (pid ? states.get(pid) : undefined) ?? { seller_id: null, state: null })
  const total = Number(order.total)

  const group = await groups.createOrderGroups({
    customer_id: order.customer_id ?? null,
    cart_id: cartId,
    checkout_order_id: order.id,
    currency_code: order.currency_code,
    total,
  })
  const links: LinkDef[] = []
  const linkSeller = (sellerId: string | null, oid: string) => {
    if (sellerId) links.push({ [SELLER_MODULE]: { seller_id: sellerId }, [Modules.ORDER]: { order_id: oid } })
    links.push({ [ORDER_GROUP_MODULE]: { order_group_id: group.id }, [Modules.ORDER]: { order_id: oid } })
  }

  // One seller: the placed order is the seller order.
  if (sellerGroups.length <= 1) {
    const sellerId = sellerGroups[0]?.seller_id ?? null
    linkSeller(sellerId, order.id)
    await link.create(links)
    await groups.createPaymentAllocations({ order_group_id: group.id, order_id: order.id, seller_id: sellerId, amount: total })
    return { group_id: group.id, seller_order_ids: [order.id], links, checkout_order: null, moved_reservations: null }
  }

  // Several sellers: one order each, delivery shared by each package's charge.
  const ship: Row | undefined = (order.shipping_methods ?? [])[0]
  const shipAmount = Number(ship?.amount ?? 0)
  let weights = sellerGroups.map(() => 0)
  try {
    const quote = await cartDeliveryQuote(container, cartId)
    const bySeller = new Map(quote.packages.map((p) => [p.seller_id ?? "none", p.deliverable ? p.amount : 0]))
    weights = sellerGroups.map((g) => bySeller.get(g.seller_id ?? "none") ?? 0)
  } catch {
    // Fall back to equal shares below.
  }
  const shipShares = shareOut(shipAmount, weights)
  const destination = order.shipping_address?.province ?? null

  const orderModule = container.resolve(Modules.ORDER)
  const inputs = sellerGroups.map((g, n) => ({
    region_id: order.region_id,
    customer_id: order.customer_id ?? undefined,
    sales_channel_id: order.sales_channel_id,
    email: order.email ?? undefined,
    currency_code: order.currency_code,
    locale: order.locale ?? null,
    status: "pending",
    no_notification: true,
    shipping_address: strip(order.shipping_address),
    billing_address: strip(order.billing_address),
    metadata: { sbm_order_group_id: group.id, sbm_checkout_order_id: order.id },
    items: g.lines.map(copyLine),
    shipping_methods: ship
      ? [
          {
            name: ship.name,
            description: ship.description ?? null,
            amount: shipShares[n],
            is_tax_inclusive: ship.is_tax_inclusive ?? false,
            shipping_option_id: ship.shipping_option_id ?? null,
            data: ship.data ?? {},
            metadata: { ...(ship.metadata ?? {}), sbm_checkout_shipping_method_id: ship.id },
            tax_lines: sellerShippingTaxLines((ship.tax_lines ?? []).map(taxLine), g.state, destination),
            adjustments: (ship.adjustments ?? []).map((a: Row) => ({ ...adjustment(a), amount: shareOut(Number(a.amount), weights)[n] })),
          },
        ]
      : [],
  }))
  const created = (await orderModule.createOrders(inputs as any)) as unknown as Row[]
  const createdIds = created.map((o) => o.id)

  // Each seller fulfils its own lines: move the stock holds to them.
  const { data: childItems } = await query.graph({ entity: "order_line_item", fields: ["id", "metadata"], filters: { id: created.flatMap((o) => (o.items ?? []).map((i: Row) => i.id)) } })
  const childFor = new Map((childItems as Row[]).map((i) => [i.metadata?.sbm_checkout_line_item_id as string, i.id as string]))
  const inventory = container.resolve(Modules.INVENTORY)
  const fromIds = items.map((i) => i.id).filter((id) => childFor.has(id))
  const holds = fromIds.length ? await inventory.listReservationItems({ line_item_id: fromIds }) : []
  let moved: PlacedGroup["moved_reservations"] = null
  if (holds.length) {
    await inventory.deleteReservationItemsByLineItem(fromIds)
    await inventory.createReservationItems(
      holds.map((h) => ({
        line_item_id: childFor.get(h.line_item_id as string)!,
        inventory_item_id: h.inventory_item_id,
        location_id: h.location_id,
        quantity: h.quantity,
        allow_backorder: h.allow_backorder,
        description: h.description ?? null,
        metadata: h.metadata ?? null,
      }))
    )
    moved = { from: fromIds, to: fromIds.map((id) => childFor.get(id)!) }
  }

  sellerGroups.forEach((g, n) => linkSeller(g.seller_id, createdIds[n]))
  await link.create(links)

  // Allocations: each seller order's own total, adding up to the payment.
  const { data: totals } = await query.graph({ entity: "order", fields: ["id", "total"], filters: { id: createdIds } })
  const totalOf = new Map((totals as Row[]).map((o) => [o.id, Number(o.total)]))
  const amounts = allocate(total, createdIds.map((id) => totalOf.get(id) ?? 0))
  await groups.createPaymentAllocations(
    createdIds.map((oid, n) => ({ order_group_id: group.id, order_id: oid, seller_id: sellerGroups[n].seller_id, amount: amounts[n] }))
  )

  // The placed order stays as the checkout record: it keeps the payment and is never fulfilled.
  const before = { id: order.id, status: order.status as string, metadata: (order.metadata ?? null) as Record<string, unknown> | null }
  await orderModule.updateOrders([{ id: order.id, status: "archived", metadata: { ...(order.metadata ?? {}), sbm_checkout: true, sbm_order_group_id: group.id } } as any])

  return { group_id: group.id, seller_order_ids: createdIds, links, checkout_order: before, moved_reservations: moved }
}

/** Compensation: puts everything back as Medusa left it, so its own rollback (and refund) can run. */
export async function undoOrderGroup(container: MedusaContainer, placed: PlacedGroup | null | undefined) {
  if (!placed) return
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const orderModule = container.resolve(Modules.ORDER)
  const inventory = container.resolve(Modules.INVENTORY)
  if (placed.links.length) await link.dismiss(placed.links).catch(() => undefined)
  if (placed.moved_reservations) {
    await inventory.deleteReservationItemsByLineItem(placed.moved_reservations.to).catch(() => undefined)
    await inventory.restoreReservationItemsByLineItem(placed.moved_reservations.from)
  }
  if (placed.checkout_order) {
    await orderModule.updateOrders([{ id: placed.checkout_order.id, status: placed.checkout_order.status, metadata: placed.checkout_order.metadata } as any])
    const children = placed.seller_order_ids.filter((id) => id !== placed.checkout_order!.id)
    if (children.length) await orderModule.softDeleteOrders(children)
  }
  await groups.deleteOrderGroups([placed.group_id])
}
