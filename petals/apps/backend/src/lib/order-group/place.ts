import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { SELLER_MODULE } from "../../modules/seller"
import { payRefusalCharges, refusalChargeOf, unpayRefusalCharges } from "../order-care/refusals"
import { cartDeliveryQuote, type CartDeliveryQuote } from "../delivery/cart"
import { sellerStatesForProducts } from "../gst-origin"
import { allocate, groupLinesBySeller, sellerShippingTaxLines, shareOut } from "./split"
import { writeOrderTerms } from "./terms"

/*
 * The seller-order split (ADR-004, ADR-007). Runs right after Medusa has
 * placed the order from the bag (order.placed subscriber, and the
 * split-ungrouped-orders job as a safety net), so Place order, the payment
 * webhook and the payment check job all end the same way. Not atomic with
 * placement: until it runs the placed order holds every item. Returns what
 * the compensation needs to undo it.
 */

type Row = Record<string, any>
type LinkDef = Record<string, Record<string, string>>

export type PlacedGroup = {
  group_id: string
  /** The order Medusa placed from the bag; never deleted by undo. */
  placed_order_id?: string
  seller_order_ids: string[]
  links: LinkDef[]
  checkout_order: { id: string; status: string; metadata: Record<string, unknown> | null } | null
  moved_reservations: { from: string[]; to: string[] } | null
  /** Courier costs of earlier refused orders this checkout paid (#271). */
  refusal_charges?: string[]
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
  "created_at",
  "canceled_at",
  "payment_collections.payment_sessions.provider_id",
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
  // Only an order still waiting to be handled; never one cancelled, completed or archived.
  if (!order || order.status !== "pending" || order.canceled_at) return null
  // The courier cost of an earlier refused order (#271) stays on the checkout: no seller sold it.
  const charges = ((order.items ?? []) as Row[]).filter(refusalChargeOf)
  const items = ((order.items ?? []) as Row[]).filter((i) => !refusalChargeOf(i))
  const states = await sellerStatesForProducts(container, items.map((i) => i.product_id))
  const sellerGroups = groupLinesBySeller(items as (Row & { id: string })[], (pid) => (pid ? states.get(pid) : undefined) ?? { seller_id: null, state: null })
  const total = Number(order.total)
  const placedAt = new Date(order.created_at ?? Date.now())
  let quote: CartDeliveryQuote | null = null
  try {
    // Dated from when the order was placed, so a late split keeps the shopper's promise and the seller's deadline.
    quote = await cartDeliveryQuote(container, cartId, placedAt, { placed: true })
  } catch {
    quote = null
  }
  const cod = (order.payment_collections ?? []).some((pc: Row) => (pc?.payment_sessions ?? []).some((ps: Row) => /cod/i.test(String(ps?.provider_id ?? ""))))
  const group = await groups.createOrderGroups({
    customer_id: order.customer_id ?? null,
    cart_id: cartId,
    checkout_order_id: order.id,
    currency_code: order.currency_code,
    total,
  })
  const terms = (orders: { order_id: string; seller_id: string | null }[]) =>
    writeOrderTerms(container, { group_id: group.id, sales_channel_id: order.sales_channel_id ?? null, placed_at: placedAt, cod, quote, orders })
  // What has been done so far, so a failure part-way is undone before it is rethrown
  // (Medusa does not run the failing step's own compensation).
  const progress: PlacedGroup = { group_id: group.id, placed_order_id: order.id, seller_order_ids: [], links: [], checkout_order: null, moved_reservations: null }
  try {
    return await split(container, { order, items, charges, sellerGroups, total, quote, terms, group_id: group.id, cartId, progress })
  } catch (e) {
    await undoOrderGroup(container, progress).catch(() => undefined)
    throw e
  }
}

type SplitInput = {
  order: Row
  items: Row[]
  charges: Row[]
  sellerGroups: ReturnType<typeof groupLinesBySeller<Row & { id: string }>>
  total: number
  quote: CartDeliveryQuote | null
  terms: (orders: { order_id: string; seller_id: string | null }[]) => Promise<unknown>
  group_id: string
  cartId: string
  progress: PlacedGroup
}

async function split(container: MedusaContainer, { order, items, charges, sellerGroups, total: paid, quote, terms, group_id, progress }: SplitInput): Promise<PlacedGroup> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const group = { id: group_id }
  const links: LinkDef[] = []
  const linkSeller = (sellerId: string | null, oid: string) => {
    if (sellerId) links.push({ [SELLER_MODULE]: { seller_id: sellerId }, [Modules.ORDER]: { order_id: oid } })
    links.push({ [ORDER_GROUP_MODULE]: { order_group_id: group.id }, [Modules.ORDER]: { order_id: oid } })
  }

  // The packages' part of the payment. The charges' prices include tax and take no coupons.
  const total = Math.round((paid - charges.reduce((a, c) => a + Number(c.unit_price) * Number(c.quantity), 0)) * 100) / 100

  // One seller and nothing else: the placed order is the seller order.
  if (sellerGroups.length <= 1 && !charges.length) {
    const sellerId = sellerGroups[0]?.seller_id ?? null
    linkSeller(sellerId, order.id)
    await link.create(links)
    progress.links = links
    progress.seller_order_ids = [order.id]
    await groups.createPaymentAllocations({ order_group_id: group.id, order_id: order.id, seller_id: sellerId, amount: total })
    await terms([{ order_id: order.id, seller_id: sellerId }])
    return progress
  }

  // Several sellers: one order each, delivery shared by each package's charge.
  const ship: Row | undefined = (order.shipping_methods ?? [])[0]
  const shipAmount = Number(ship?.amount ?? 0)
  // Weights from each seller package's charge; equal shares if the quote is unavailable.
  const bySeller = new Map((quote?.packages ?? []).map((p) => [p.seller_id ?? "none", p.deliverable ? p.amount : 0]))
  const weights = sellerGroups.map((g) => bySeller.get(g.seller_id ?? "none") ?? 0)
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
  progress.seller_order_ids = created.map((o) => o.id)
  // createOrders doesn't keep the input order: match each new order to its seller group by its lines.
  const groupOfLine = new Map(sellerGroups.flatMap((g, n) => g.lines.map((l) => [l.id as string, n] as const)))
  const { data: createdLines } = await query.graph({ entity: "order", fields: ["id", "items.metadata"], filters: { id: created.map((o) => o.id) } })
  const createdIds: string[] = new Array(sellerGroups.length)
  for (const o of createdLines as Row[]) {
    const n = groupOfLine.get(o.items?.[0]?.metadata?.sbm_checkout_line_item_id)
    if (n === undefined || createdIds[n]) throw new Error(`Seller order ${o.id} could not be matched to its seller.`)
    createdIds[n] = o.id
  }
  if (createdIds.some((id) => !id)) throw new Error("A seller order is missing after the split.")


  // Each seller fulfils its own lines: move the stock holds to them.
  const { data: childItems } = await query.graph({ entity: "order_line_item", fields: ["id", "metadata"], filters: { id: created.flatMap((o) => (o.items ?? []).map((i: Row) => i.id)) } })
  const childFor = new Map((childItems as Row[]).map((i) => [i.metadata?.sbm_checkout_line_item_id as string, i.id as string]))
  const inventory = container.resolve(Modules.INVENTORY)
  const fromIds = items.map((i) => i.id).filter((id) => childFor.has(id))
  const holds = fromIds.length ? await inventory.listReservationItems({ line_item_id: fromIds }) : []
  if (holds.length) {
    // Recorded first: undo restores the originals and deletes whatever was re-created.
    progress.moved_reservations = { from: fromIds, to: fromIds.map((id) => childFor.get(id)!) }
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
  }

  sellerGroups.forEach((g, n) => linkSeller(g.seller_id, createdIds[n]))
  await link.create(links)
  progress.links = links

  // Allocations: each seller order's own total, adding up to the payment.
  const { data: totals } = await query.graph({ entity: "order", fields: ["id", "total"], filters: { id: createdIds } })
  const totalOf = new Map((totals as Row[]).map((o) => [o.id, Number(o.total)]))
  const sellerTotals = createdIds.map((id) => totalOf.get(id) ?? 0)
  // The seller orders must add up to what was paid (rounding only); otherwise stop and undo.
  const gap = Math.abs(sellerTotals.reduce((a, t) => a + t, 0) - total)
  if (gap > 1) throw new Error(`Seller orders add up to ${total - gap} or ${total + gap}, not the ${total} paid; split undone.`)
  const amounts = allocate(total, sellerTotals)
  await groups.createPaymentAllocations(
    createdIds.map((oid, n) => ({ order_group_id: group.id, order_id: oid, seller_id: sellerGroups[n].seller_id, amount: amounts[n] }))
  )
  await terms(createdIds.map((oid, n) => ({ order_id: oid, seller_id: sellerGroups[n].seller_id })))

  if (charges.length) progress.refusal_charges = await payRefusalCharges(container, charges, group.id, order.customer_id ?? null)

  // The placed order stays as the checkout record: it keeps the payment and is never fulfilled.
  // Archive only if the order is still pending (one conditional write): if it was cancelled
  // meanwhile, nothing is overwritten and the split is undone. Noted for undo only once
  // written, so undo never touches a status this split did not set.
  const archived = await orderModule.updateOrders(
    { id: order.id, status: "pending", canceled_at: null } as any,
    { status: "archived", metadata: { ...(order.metadata ?? {}), sbm_checkout: true, sbm_order_group_id: group.id } } as any
  )
  if (!archived?.length) throw new Error(`Order ${order.id} changed during the split; split undone.`)
  progress.checkout_order = { id: order.id, status: order.status as string, metadata: (order.metadata ?? null) as Record<string, unknown> | null }

  return progress
}

/** Compensation: puts everything back as Medusa left it, so its own rollback (and refund) can run. */
export async function undoOrderGroup(container: MedusaContainer, placed: PlacedGroup | null | undefined) {
  if (!placed) return
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const orderModule = container.resolve(Modules.ORDER)
  const inventory = container.resolve(Modules.INVENTORY)
  if (placed.refusal_charges?.length) await unpayRefusalCharges(container, placed.refusal_charges)
  if (placed.links.length) await link.dismiss(placed.links).catch(() => undefined)
  if (placed.moved_reservations) {
    await inventory.deleteReservationItemsByLineItem(placed.moved_reservations.to).catch(() => undefined)
    // A placed order cancelled meanwhile must not get its stock holds back.
    const placedId = placed.placed_order_id ?? placed.checkout_order?.id
    const { data: now } = placedId
      ? await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["status", "canceled_at"], filters: { id: placedId } })
      : { data: [] }
    const current = now[0] as Row | undefined
    // Missing or cancelled: never give stock holds back.
    if (current && current.status !== "canceled" && !current.canceled_at) {
      await inventory.restoreReservationItemsByLineItem(placed.moved_reservations.from)
    }
  }
  if (placed.checkout_order) {
    await orderModule.updateOrders([{ id: placed.checkout_order.id, status: placed.checkout_order.status, metadata: placed.checkout_order.metadata } as any])
  }
  // Seller orders created by this split (never the placed order itself). Hard-deleted: they are
  // copies, not GST records, and must not keep the shopper's address around.
  const placedId = placed.placed_order_id ?? placed.checkout_order?.id
  const children = placed.seller_order_ids.filter((id) => id !== placedId)
  if (children.length) await orderModule.deleteOrders(children)
  const written = await groups.listOrderTerms({ order_group_id: placed.group_id }, { select: ["id"] })
  if (written.length) await groups.deleteOrderTerms(written.map((t) => t.id))
  await groups.deleteOrderGroups([placed.group_id])
}
