import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { ORDER_GROUP_MODULE } from "../modules/order-group"
import type OrderGroupModuleService from "../modules/order-group/service"
import { refusalsForOrder } from "./order-care/refusals"
import { groupNumber } from "./order-group/number"
import { PUBLIC_SELLER_FIELDS, publicSellerDetails } from "./seller-public"
import { SHIPMENT_DETAIL_FIELDS, SHIPMENT_STATUS_FIELDS, shipmentTimeline, shipmentTracking } from "./shipping/shopper-view"

/*
 * The shopper's orders (#181 list, #182 detail; lifecycles §1–2, design
 * canvas "Account" orders and detail). What the shopper sees as one order is
 * the order group (SBM-1001); each seller's Medusa order is one package.
 *
 * Package status comes from Medusa's own fields plus the marketplace steps
 * Medusa doesn't have (seller accepts #113, courier events #91):
 * cancelled → canceled; a return → return requested / returned; fulfilment
 * delivered_at → delivered, shipped_at → shipped, packed_at → packed; the
 * seller accepted it → accepted; else placed. Shoppers see the labels, never the codes.
 */

export const ORDER_TABS = ["all", "in_progress", "delivered", "returns"] as const
export type OrderTab = (typeof ORDER_TABS)[number]

export const ListMyOrders = z
  .object({
    tab: z.enum(ORDER_TABS).default("all"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

export type PackageStatus =
  | "placed"
  | "accepted"
  | "packed"
  | "shipped"
  | "delivered"
  | "return_requested"
  | "returned"
  | "cancelled"
  // Courier steps (#91), from the package's shipment (lifecycles §2).
  | "out_for_delivery"
  | "delivery_failed"
  | "rto"
  | "rto_delivered"
  | "lost_or_damaged"

export const PACKAGE_LABEL: Record<PackageStatus, string> = {
  placed: "Order placed",
  accepted: "Seller is packing",
  packed: "Packed",
  shipped: "Shipped",
  delivered: "Delivered",
  return_requested: "Return requested",
  returned: "Returned",
  cancelled: "Cancelled",
  out_for_delivery: "Out for delivery",
  delivery_failed: "Delivery attempt failed",
  rto: "Returning to seller",
  rto_delivered: "Returned to seller",
  lost_or_damaged: "We're sorting this out",
}

const IN_PROGRESS: PackageStatus[] = ["placed", "accepted", "packed", "shipped", "out_for_delivery", "delivery_failed", "rto"]

type Row = Record<string, any>
const at = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

type Fulfilment = { packed_at?: unknown; shipped_at?: unknown; delivered_at?: unknown; canceled_at?: unknown; labels?: ({ tracking_number?: string | null; tracking_url?: string | null } | null)[] | null }

/** The package's status and its timestamps, from Medusa's own fields and, once it ships, its shipment (#91). */
export function packageState(order: Row): { status: PackageStatus; packed_at: string | null; shipped_at: string | null; delivered_at: string | null; canceled_at: string | null } {
  const live = ((order.fulfillments ?? []) as (Fulfilment | null)[]).filter((f): f is Fulfilment => !!f && !f.canceled_at)
  const first = (k: keyof Fulfilment) => live.map((f) => at(f[k])).filter((v): v is string => !!v).sort()[0] ?? null
  const ship = order.package_shipment as Row | null | undefined
  const times = { packed_at: first("packed_at"), shipped_at: first("shipped_at") ?? at(ship?.shipped_at), delivered_at: first("delivered_at") ?? at(ship?.delivered_at), canceled_at: at(order.canceled_at) }
  if (order.status === "canceled" || order.canceled_at) return { status: "cancelled", ...times }
  const returns = ((order.returns ?? []) as ({ status?: string } | null)[]).filter((r) => r && r.status !== "canceled")
  if (returns.some((r) => r!.status === "received" || r!.status === "partially_received")) return { status: "returned", ...times }
  if (returns.length) return { status: "return_requested", ...times }
  const tracked = shipmentStatus(ship?.package_status)
  if (tracked) return { status: tracked, ...times }
  if (times.delivered_at) return { status: "delivered", ...times }
  if (times.shipped_at) return { status: "shipped", ...times }
  if (times.packed_at) return { status: "packed", ...times }
  if (order.package_acceptance?.accepted_at) return { status: "accepted", ...times }
  return { status: "placed", ...times }
}

/** The courier step from the package's shipment row (#91); placed and packed still come from Medusa. */
function shipmentStatus(s: unknown): PackageStatus | null {
  switch (s) {
    case "shipped":
    case "out_for_delivery":
    case "delivered":
    case "delivery_failed":
    case "rto":
    case "rto_delivered":
    case "lost_or_damaged":
      return s
    case "cancelled":
      return "cancelled"
    default:
      return null
  }
}

/** Which tabs an order (its packages) shows under. */
export function tabsOf(statuses: PackageStatus[]): OrderTab[] {
  const tabs: OrderTab[] = ["all"]
  if (statuses.some((s) => IN_PROGRESS.includes(s))) tabs.push("in_progress")
  const open = statuses.filter((s) => s !== "cancelled")
  if (open.length && open.every((s) => s === "delivered")) tabs.push("delivered")
  if (statuses.some((s) => s === "return_requested" || s === "returned")) tabs.push("returns")
  return tabs
}

/** Everything `packageState` reads. */
export const STATUS_FIELDS = ["id", "status", "canceled_at", "fulfillments.packed_at", "fulfillments.shipped_at", "fulfillments.delivered_at", "fulfillments.canceled_at", "returns.status", "package_acceptance.accepted_at", ...SHIPMENT_STATUS_FIELDS]

/** Up to this many orders are considered for the tabs (newest first); pages are 20–50. */
const MAX_GROUPS = 1000

/** GET /store/v1/orders: the signed-in shopper's orders, newest first, one card per checkout. */
export async function listMyOrders(container: MedusaContainer, customerId: string, { tab, limit, offset }: { tab: OrderTab; limit: number; offset: number }) {
  // Never list without an owner (an empty filter would match every shopper's orders).
  if (!customerId) return { orders: [], count: 0, counts: { all: 0, in_progress: 0, delivered: 0, returns: 0 }, limit, offset }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const all = await groups.listOrderGroups({ customer_id: customerId }, { relations: ["allocations"], order: { created_at: "DESC" }, take: MAX_GROUPS })
  const orderIds = all.flatMap((g) => g.allocations.map((a) => a.order_id))
  const { data: statusRows } = orderIds.length ? await query.graph({ entity: "order", fields: STATUS_FIELDS, filters: { id: orderIds } }) : { data: [] }
  const stateOf = new Map((statusRows as Row[]).map((o) => [o.id as string, packageState(o)]))
  const counts: Record<OrderTab, number> = { all: 0, in_progress: 0, delivered: 0, returns: 0 }
  const inTab = all.filter((g) => {
    const tabs = tabsOf(g.allocations.map((a) => stateOf.get(a.order_id)?.status ?? "placed"))
    for (const t of tabs) counts[t]++
    return tabs.includes(tab)
  })
  const page = inTab.slice(offset, offset + limit)
  const pageIds = page.flatMap((g) => g.allocations.map((a) => a.order_id))
  const [{ data: rows }, { data: terms }] = pageIds.length
    ? await Promise.all([
        query.graph({ entity: "order", fields: ["id", "created_at", "seller.display_name", "items.id", "items.title", "items.product_title", "items.quantity", "items.thumbnail"], filters: { id: pageIds } }),
        query.graph({ entity: "order_terms", fields: ["order_id", "arrives_to", "return_window_days"], filters: { order_id: pageIds } }),
      ])
    : [{ data: [] }, { data: [] }]
  const byId = new Map((rows as Row[]).map((o) => [o.id as string, o]))
  const termsOf = new Map((terms as Row[]).map((t) => [t.order_id as string, t]))

  return {
    orders: page.map((g) => {
      const packages = g.allocations
        .map((a) => byId.get(a.order_id))
        .filter((o): o is Row => !!o)
        .map((o) => {
          const s = stateOf.get(o.id) ?? packageState({})
          const t = termsOf.get(o.id)
          return {
            order_id: o.id as string,
            seller_name: (o.seller?.display_name as string | undefined) ?? null,
            status: s.status,
            label: PACKAGE_LABEL[s.status],
            arrives_to: (t?.arrives_to as string | undefined) ?? null,
            delivered_at: s.delivered_at,
            return_until: s.delivered_at && t ? addDays(s.delivered_at, Number(t.return_window_days ?? 0)) : null,
            items: ((o.items ?? []) as Row[]).map((i) => ({ title: (i.product_title ?? i.title) as string, quantity: Number(i.quantity), thumbnail: (i.thumbnail as string | null) ?? null })),
          }
        })
      return {
        id: g.checkout_order_id,
        number: groupNumber(g.display_id),
        placed_at: at(g.created_at),
        item_count: packages.reduce((a, p) => a + p.items.reduce((b, i) => b + i.quantity, 0), 0),
        total: Number(g.total),
        currency_code: g.currency_code,
        packages,
      }
    }),
    count: inTab.length,
    counts,
    limit,
    offset,
  }
}

/** ISO date `days` after an ISO time, as an IST calendar date. */
export function addDays(iso: string, days: number): string {
  const d = new Date(new Date(iso).getTime() + 5.5 * 3_600_000 + days * 86_400_000)
  return d.toISOString().slice(0, 10)
}

type Step = { key: string; label: string; at: string | null; done: boolean }

/** GET /store/v1/orders/:id: one checkout for its owner, package by package. `id` is the order Medusa placed from the bag. */
export async function myOrderDetail(container: MedusaContainer, customerId: string, checkoutOrderId: string) {
  if (!customerId || !checkoutOrderId) return null
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  // Ownership: the group must be this shopper's (order numbers are sequential; ids are never trusted alone).
  const [group] = await groups.listOrderGroups({ checkout_order_id: checkoutOrderId, customer_id: customerId }, { relations: ["allocations"] })
  if (!group) return null
  const ids = group.allocations.map((a) => a.order_id)
  const [{ data: checkoutRows }, { data: rows }, { data: terms }, refusals] = await Promise.all([
    query.graph({
      entity: "order",
      fields: [
        "id",
        "created_at",
        "shipping_address.first_name",
        "shipping_address.last_name",
        "shipping_address.address_1",
        "shipping_address.address_2",
        "shipping_address.city",
        "shipping_address.province",
        "shipping_address.postal_code",
        "item_total",
        "shipping_total",
        "discount_total",
        "total",
        "payment_collections.payments.provider_id",
      ],
      filters: { id: group.checkout_order_id },
    }),
    query.graph({
      entity: "order",
      fields: [
        ...STATUS_FIELDS,
        "created_at",
        ...PUBLIC_SELLER_FIELDS,
        "seller.city",
        "fulfillments.labels.tracking_number",
        "fulfillments.labels.tracking_url",
        ...SHIPMENT_DETAIL_FIELDS,
        // The package's GST invoice once issued (#90): number and date only.
        "invoice.number",
        "invoice.invoice_date",
        "items.id",
        "items.title",
        "items.product_title",
        "items.variant_title",
        "items.quantity",
        "items.thumbnail",
        "items.product_id",
        "items.product.product_curation.returnable",
      ],
      filters: { id: ids },
    }),
    query.graph({ entity: "order_terms", fields: ["order_id", "arrives_from", "arrives_to", "return_window_days", "cod", "cod_fee"], filters: { order_id: ids } }),
    refusalsForOrder(container, group.id, ids),
  ])
  const checkout = checkoutRows[0] as Row | undefined
  if (!checkout) return null
  const byId = new Map((rows as Row[]).map((o) => [o.id as string, o]))
  const termsOf = new Map((terms as Row[]).map((t) => [t.order_id as string, t]))
  const cod = (terms as Row[]).some((t) => t.cod)
  const codFee = (terms as Row[]).reduce((a, t) => a + Number(t.cod_fee ?? 0), 0)
  const providers = ((checkout.payment_collections ?? []) as Row[]).flatMap((pc) => ((pc?.payments ?? []) as Row[]).map((p) => String(p?.provider_id ?? "")))
  const a = checkout.shipping_address as Row | null

  return {
    id: group.checkout_order_id,
    number: groupNumber(group.display_id),
    placed_at: at(checkout.created_at),
    payment: {
      method: cod || providers.some((p) => p.includes("cod")) ? "cod" : "online",
      items: Math.round((Number(checkout.item_total ?? 0) - refusals.paid_here.reduce((a, c) => a + c.amount, 0)) * 100) / 100,
      // The courier cost of earlier refused orders, paid with this one (#271).
      refusal_charges: refusals.paid_here,
      // The COD fee is inside the delivery charge (#89); shown apart.
      delivery: Math.round((Number(checkout.shipping_total ?? 0) - codFee) * 100) / 100,
      cod_fee: codFee,
      discount: Number(checkout.discount_total ?? 0),
      total: Number(group.total),
      currency_code: group.currency_code,
    },
    address: a
      ? { name: [a.first_name, a.last_name].filter(Boolean).join(" "), address_1: a.address_1 ?? "", address_2: a.address_2 ?? null, city: a.city ?? "", province: a.province ?? "", postal_code: a.postal_code ?? "" }
      : null,
    packages: ids
      .map((id) => byId.get(id))
      .filter((o): o is Row => !!o)
      .map((o) => {
        const s = packageState(o)
        const t = termsOf.get(o.id)
        const window = Number(t?.return_window_days ?? 0)
        const label = ((o.fulfillments ?? []) as Row[]).flatMap((f) => (f?.labels ?? []) as Row[]).find((l) => l?.tracking_number)
        const steps: Step[] =
          s.status === "cancelled"
            ? [
                { key: "placed", label: "Ordered", at: at(o.created_at), done: true },
                { key: "cancelled", label: "Cancelled", at: s.canceled_at, done: true },
              ]
            : [
                { key: "placed", label: "Ordered", at: at(o.created_at), done: true },
                ...(o.package_acceptance?.accepted_at ? [{ key: "accepted", label: "Accepted by seller", at: at(o.package_acceptance.accepted_at), done: true }] : []),
                { key: "packed", label: "Packed by seller", at: s.packed_at, done: !!s.packed_at || !!s.shipped_at || !!s.delivered_at },
                { key: "shipped", label: "Shipped", at: s.shipped_at, done: !!s.shipped_at || !!s.delivered_at },
                { key: "delivered", label: "Delivered", at: s.delivered_at, done: !!s.delivered_at },
              ]
        // Courier steps (#91): out for delivery, failed attempts, RTO, lost.
        const shipmentSteps = shipmentTimeline(s.status, steps, o.package_shipment)
        return {
          order_id: o.id as string,
          seller_name: (o.seller?.display_name as string | undefined) ?? null,
          seller_city: (o.seller?.city as string | undefined) ?? null,
          seller_details: o.seller ? publicSellerDetails(o.seller, container.resolve(ContainerRegistrationKeys.LOGGER)) : null,
          status: s.status,
          label: PACKAGE_LABEL[s.status],
          arrives_from: (t?.arrives_from as string | undefined) ?? null,
          arrives_to: (t?.arrives_to as string | undefined) ?? null,
          tracking: shipmentTracking(o.package_shipment) ?? (label ? { number: String(label.tracking_number), url: typeof label.tracking_url === "string" && /^https:\/\//.test(label.tracking_url) ? label.tracking_url : null } : null),
          steps: shipmentSteps,
          refusal_charge: refusals.of.get(o.id) ?? null,
          invoice: o.invoice?.number ? { number: String(o.invoice.number), date: String(o.invoice.invoice_date) } : null,
          return_window_days: window,
          return_until: s.delivered_at && window > 0 ? addDays(s.delivered_at, window) : null,
          items: ((o.items ?? []) as Row[]).map((i) => ({
            id: i.id as string,
            title: (i.product_title ?? i.title) as string,
            variant: (i.variant_title as string | null) ?? null,
            quantity: Number(i.quantity),
            thumbnail: (i.thumbnail as string | null) ?? null,
            returnable: window > 0 && i.product?.product_curation?.returnable !== false,
          })),
        }
      }),
  }
}
