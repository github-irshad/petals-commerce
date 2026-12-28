import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { orderMoneyRules, type MoneyRules } from "../money-rules"
import { packageState, type PackageStatus } from "../shopper-orders"
import { SHIPMENT_STATUS_FIELDS } from "../shipping/shopper-view"

/*
 * One package (seller order) with everything cancellations (#44) and
 * returns (#45) decide on: its group and owner, its share of the payment
 * (ADR-004), its order terms, its Medusa status and the checkout order's
 * payments (ADR-007: the payment stays on the checkout order).
 */

type Row = Record<string, any>

export type CheckoutPayment = { id: string; provider_id: string; captured: number; refunded: number; canceled: boolean }

export type PackageInfo = {
  order_id: string
  group_id: string
  cart_id: string
  checkout_order_id: string
  customer_id: string | null
  seller_id: string | null
  currency_code: string
  allocation: number
  status: PackageStatus
  delivered_at: string | null
  shipped_at: string | null
  packed_at: string | null
  /** When the seller must have accepted it (#113); null never cancels it. */
  accept_by: string | null
  cod: boolean
  return_window_days: number
  /** What the shopper paid for delivery, coupon taken off, any cash on delivery fee included. */
  delivery_paid: number
  /** The money rules it was sold under (#267). */
  money: MoneyRules
  items: { id: string; title: string; quantity: number; total: number; product_id: string | null; returnable: boolean | null; product_type: string | null; categories: string[] }[]
  /** Live (not cancelled) fulfilments; shipped ones have shipped_at. */
  fulfillments: { id: string; shipped_at: string | null; location_id: string | null }[]
  returns: { id: string; status: string }[]
  /** The checkout order's payments; on the package itself only when it is the checkout order. */
  payments: CheckoutPayment[]
  /** The package's own uncaptured payments (COD, single seller), cancelled with it. */
  own_uncaptured_payment_ids: string[]
}

const sum = (rows: Row[] | null | undefined) => (rows ?? []).reduce((a, r) => a + Number(r?.amount ?? 0), 0)

function paymentsOf(order: Row | undefined): CheckoutPayment[] {
  return ((order?.payment_collections ?? []) as Row[]).flatMap((pc) =>
    ((pc?.payments ?? []) as Row[]).filter(Boolean).map((p) => ({
      id: p.id as string,
      provider_id: String(p.provider_id ?? ""),
      captured: sum(p.captures),
      refunded: sum(p.refunds),
      canceled: !!p.canceled_at,
    }))
  )
}

const PAYMENT_FIELDS = [
  "payment_collections.payments.id",
  "payment_collections.payments.provider_id",
  "payment_collections.payments.canceled_at",
  "payment_collections.payments.captures.amount",
  "payment_collections.payments.refunds.amount",
]

/** The package, or null when it isn't a grouped seller order (never the archived checkout record of a multi-seller bag). */
export async function loadPackage(container: MedusaContainer, orderId: string): Promise<PackageInfo | null> {
  if (!orderId) return null
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [allocation] = await groups.listPaymentAllocations({ order_id: orderId }, { relations: ["order_group"] })
  const group = allocation?.order_group as Row | undefined
  if (!allocation || !group) return null
  const single = group.checkout_order_id === orderId
  const [{ data: rows }, { data: checkoutRows }, [terms]] = await Promise.all([
    query.graph({
      entity: "order",
      fields: [
        "id",
        "status",
        "canceled_at",
        "customer_id",
        "currency_code",
        "fulfillments.id",
        "fulfillments.location_id",
        "fulfillments.packed_at",
        "fulfillments.shipped_at",
        "fulfillments.delivered_at",
        "fulfillments.canceled_at",
        "returns.id",
        "returns.status",
        "items.id",
        "items.title",
        "items.product_title",
        "items.quantity",
        // Order totals asked for so Medusa works out each line's total (tax and discounts included).
        "item_total",
        "shipping_total",
        "items.total",
        "items.unit_price",
        "items.product_id",
        "items.product_type",
        "items.product.product_curation.returnable",
        "items.product.categories.handle",
        "items.product.categories.parent_category.handle",
        "seller.id",
        "package_acceptance.accepted_at",
        // The courier step once it ships (#91), so cancel and return rules see it.
        ...SHIPMENT_STATUS_FIELDS,
        ...(single ? PAYMENT_FIELDS : []),
      ],
      filters: { id: orderId },
    }),
    single ? Promise.resolve({ data: [] as Row[] }) : query.graph({ entity: "order", fields: ["id", ...PAYMENT_FIELDS], filters: { id: group.checkout_order_id } }),
    groups.listOrderTerms({ order_id: orderId }, { take: 1 }),
  ])
  const order = rows[0] as Row | undefined
  if (!order) return null
  const s = packageState(order)
  const payments = paymentsOf(single ? order : (checkoutRows[0] as Row | undefined))
  const providers = payments.map((p) => p.provider_id)
  return {
    order_id: orderId,
    group_id: group.id,
    cart_id: group.cart_id,
    checkout_order_id: group.checkout_order_id,
    customer_id: (group.customer_id as string | null) ?? null,
    seller_id: (order.seller?.id as string | undefined) ?? (allocation.seller_id as string | null) ?? null,
    currency_code: String(order.currency_code ?? group.currency_code),
    allocation: Number(allocation.amount),
    status: s.status,
    delivered_at: s.delivered_at,
    shipped_at: s.shipped_at,
    packed_at: s.packed_at,
    accept_by: terms?.accept_by ? new Date(terms.accept_by).toISOString() : null,
    cod: !!terms?.cod || providers.some((p) => /cod/i.test(p)),
    return_window_days: Number(terms?.return_window_days ?? 0),
    delivery_paid: Math.max(0, Number(order.shipping_total ?? 0)),
    money: orderMoneyRules(terms),
    items: ((order.items ?? []) as Row[]).filter(Boolean).map((i) => ({
      id: i.id as string,
      title: String(i.product_title ?? i.title ?? "Item"),
      quantity: Number(i.quantity),
      // Medusa's line total (tax and discounts included). A fully discounted line is 0, never the list price;
      // the unit price stands in only when Medusa gave no total at all.
      total: i.total === null || i.total === undefined ? Number(i.unit_price ?? 0) * Number(i.quantity ?? 0) : Number(i.total),
      product_id: (i.product_id as string | null) ?? null,
      returnable: (i.product?.product_curation?.returnable as boolean | null | undefined) ?? null,
      product_type: (i.product_type as string | null) ?? null,
      categories: ((i.product?.categories ?? []) as Row[]).flatMap((c) => [c?.handle, c?.parent_category?.handle]).filter((h): h is string => typeof h === "string"),
    })),
    fulfillments: ((order.fulfillments ?? []) as Row[])
      .filter((f) => f && !f.canceled_at)
      .map((f) => ({ id: f.id as string, shipped_at: f.shipped_at ? new Date(f.shipped_at).toISOString() : null, location_id: (f.location_id as string | null) ?? null })),
    returns: ((order.returns ?? []) as Row[]).filter(Boolean).map((r) => ({ id: r.id as string, status: String(r.status) })),
    payments,
    own_uncaptured_payment_ids: single ? payments.filter((p) => p.captured === 0 && !p.canceled).map((p) => p.id) : [],
  }
}

/** The online payment a package's refund goes back to: a captured, non-COD payment on the checkout order with enough left. */
export function refundablePayment(payments: CheckoutPayment[], amount: number): CheckoutPayment | null {
  return payments.find((p) => !/cod/i.test(p.provider_id) && p.captured - p.refunded >= amount - 0.005) ?? null
}

const ORDER_ID = /^order_[A-Za-z0-9]{1,60}$/

/**
 * The signed-in shopper's own package: the checkout must be theirs and the
 * package one of its seller orders. Anything else is null (a 404), so
 * sequential numbers and guessed ids reveal nothing.
 */
export async function ownPackage(container: MedusaContainer, customerId: string | undefined, checkoutOrderId: string, packageId: string) {
  if (!customerId || !ORDER_ID.test(checkoutOrderId ?? "") || !ORDER_ID.test(packageId ?? "")) return null
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [group] = await groups.listOrderGroups({ checkout_order_id: checkoutOrderId, customer_id: customerId }, { relations: ["allocations"] })
  if (!group || !group.allocations.some((a) => a.order_id === packageId)) return null
  const pkg = await loadPackage(container, packageId)
  return pkg && pkg.customer_id === customerId ? pkg : null
}
