import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { getBrandConfigForSalesChannels } from "../brand-config"
import type { CartDeliveryQuote } from "../delivery/cart"
import { categoryParents, FEE_GST_PERCENT, feeTableAt, orderFeeTerms } from "../fees"
import { promotionShares, splitDiscount, type DiscountLine } from "../discounts"
import { moneyRulesAt } from "../money-rules"
import { acceptBy, dispatchCalendar, parseDispatchRules, parseDispatchSettings } from "../dispatch"
import { shareOut } from "./split"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { POLICY_MODULE } from "../../modules/policy"
import type PolicyModuleService from "../../modules/policy/service"
import { SELLER_MODULE } from "../../modules/seller"
import type SellerModuleService from "../../modules/seller/service"

/*
 * Order terms (#202): what each seller order was sold under, captured once
 * when the checkout is grouped. Fees come from the fee version in force when
 * the order was placed (#119), item by item.
 */
const DEFAULT_RETURN_WINDOW_DAYS = 3

export type TermsFor = { order_id: string; seller_id: string | null }

type Row = Record<string, any>

type AdjustedLine = { id: string; total: unknown; original_total: unknown; adjustments?: (Row | null)[] | null }

/** Each order's items as the fee table needs them (what was paid, the product's categories), with the coupons on them and on the delivery. */
async function soldItems(container: MedusaContainer, orderIds: string[]) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [
      "id",
      "item_total",
      "shipping_total",
      "items.id",
      "items.quantity",
      "items.total",
      "items.original_total",
      "items.adjustments.amount",
      "items.adjustments.promotion_id",
      "items.product.categories.id",
      "shipping_methods.id",
      "shipping_methods.total",
      "shipping_methods.original_total",
      "shipping_methods.adjustments.amount",
      "shipping_methods.adjustments.promotion_id",
    ],
    filters: { id: orderIds },
  })
  return new Map(
    (data as Row[]).map((o) => [
      o.id as string,
      {
        items: ((o.items ?? []) as Row[]).filter(Boolean).map((i) => ({
          id: i.id as string,
          quantity: Number(i.quantity),
          total: Number(i.total),
          original_total: i.original_total,
          adjustments: i.adjustments as (Row | null)[] | null,
          category_ids: ((i.product?.categories ?? []) as (Row | null)[]).map((c) => c?.id).filter((id): id is string => !!id),
        })),
        delivery: ((o.shipping_methods ?? []) as AdjustedLine[]).filter(Boolean),
      },
    ])
  )
}

export async function writeOrderTerms(
  container: MedusaContainer,
  input: { group_id: string; sales_channel_id: string | null; placed_at: Date; cod: boolean; quote: CartDeliveryQuote | null; orders: TermsFor[] }
) {
  const policy = container.resolve(POLICY_MODULE) as PolicyModuleService
  const [shopperTerms, returns, privacy] = await Promise.all(["shopper_terms", "returns", "privacy"].map((t) => policy.currentVersion(t, input.placed_at)))
  const brand = await getBrandConfigForSalesChannels(container, input.sales_channel_id ? [input.sales_channel_id] : [], ["id", "return_window_days", "dispatch_rules"])
  const returnWindow = Number((brand as { return_window_days?: number } | null)?.return_window_days ?? DEFAULT_RETURN_WINDOW_DAYS)

  // The agreement version each seller had signed by then (latest signature).
  const sellerIds = [...new Set(input.orders.map((o) => o.seller_id).filter((id): id is string => !!id))]
  const { data: agreements } = sellerIds.length
    ? await container.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "seller_agreement",
        fields: ["version", "signed_at", "seller_id"],
        filters: { seller_id: sellerIds, signed_at: { $lte: input.placed_at } },
      })
    : { data: [] }
  const agreementOf = new Map<string, string>()
  for (const a of (agreements as { version: string; signed_at: string; seller_id: string }[]).sort((x, y) => (x.signed_at < y.signed_at ? -1 : 1))) {
    agreementOf.set(a.seller_id, a.version)
  }
  // The accept window (#113) runs in each seller's working hours, counted from now (when the
  // seller first sees the order), so a late split never leaves them less time.
  const now = new Date()
  const rules = parseDispatchRules((brand as { dispatch_rules?: unknown } | null)?.dispatch_rules)
  const sellerRows = sellerIds.length
    ? await (container.resolve(SELLER_MODULE) as SellerModuleService).listSellers({ id: sellerIds }, { select: ["id", "dispatch_settings"], take: sellerIds.length })
    : []
  const acceptByOf = new Map(sellerRows.map((s) => [s.id, acceptBy(now, rules.accept_hours, dispatchCalendar(parseDispatchSettings(s.dispatch_settings), rules))]))
  const [fees, parents, soldOf, money] = await Promise.all([
    feeTableAt(container, input.placed_at),
    categoryParents(container),
    soldItems(container, input.orders.map((o) => o.order_id)),
    moneyRulesAt(container, input.placed_at),
  ])
  const promotionIds = [...soldOf.values()].flatMap((s) => [...s.items, ...s.delivery]).flatMap((l) => (l.adjustments ?? []).map((a) => a?.promotion_id)).filter((id): id is string => !!id)
  const shares = await promotionShares(container, promotionIds, money.rules.discounts)
  const sum = (amounts: number[]) => Math.round(amounts.reduce((a, n) => a + n, 0) * 100) / 100
  const packageOf = new Map((input.quote?.packages ?? []).map((p) => [p.seller_id ?? "none", p]))
  // The COD fee (#89) is inside the delivery price, shared like it: by each package's charge (ADR-007).
  const codFee = input.cod && input.quote?.deliverable ? input.quote.cod_fee : 0
  const codShares = shareOut(codFee, input.orders.map((o) => {
    const p = packageOf.get(o.seller_id ?? "none")
    return p && p.deliverable ? p.amount : 0
  }))

  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  return groups.createOrderTerms(
    input.orders.map((o, n) => {
      const p = packageOf.get(o.seller_id ?? "none")
      const priced = p && p.deliverable ? p : null
      const { items, delivery } = soldOf.get(o.order_id) ?? { items: [], delivery: [] }
      const discounts = items.map((i): DiscountLine => ({ line_item_id: i.id, ...splitDiscount(i, shares) }))
      const feeTerms = orderFeeTerms(
        fees.rules,
        parents,
        // The seller is paid as if the shopper had paid our part of the coupon, so fees go by that price too (#266).
        items.map((i, k) => ({ ...i, total: sum([i.total, discounts[k].platform]) }))
      )
      return {
        order_id: o.order_id,
        order_group_id: input.group_id,
        seller_id: o.seller_id,
        fee_rule: fees.version,
        commission_percent: feeTerms.commission_percent,
        fixed_fee: feeTerms.fixed_fee,
        fee_lines: feeTerms.fee_lines as unknown as Record<string, unknown>,
        fee_gst_percent: FEE_GST_PERCENT,
        money_rule: money.version,
        money_rules: money.rules as unknown as Record<string, unknown>,
        discount_lines: discounts as unknown as Record<string, unknown>,
        platform_discount: sum(discounts.map((d) => d.platform)),
        seller_discount: sum(discounts.map((d) => d.seller)),
        platform_delivery_discount: sum(delivery.map((d) => splitDiscount(d, shares).platform)),
        delivery_zone: priced?.zone ?? null,
        weight_slab_g: priced?.chargeable_weight_g ?? null,
        delivery_charge: priced?.amount ?? 0,
        arrives_from: priced?.arrives_from ?? null,
        arrives_to: priced?.arrives_to ?? null,
        dispatch_by: priced ? new Date(priced.dispatch_by) : null,
        accept_by: (o.seller_id && acceptByOf.get(o.seller_id)) || null,
        return_window_days: returnWindow,
        cod: input.cod,
        cod_fee: codShares[n] ?? 0,
        shopper_terms_version: shopperTerms?.version ?? null,
        returns_policy_version: returns?.version ?? null,
        privacy_version: privacy?.version ?? null,
        seller_agreement_version: o.seller_id ? agreementOf.get(o.seller_id) ?? null : null,
        placed_at: input.placed_at,
      }
    })
  )
}
