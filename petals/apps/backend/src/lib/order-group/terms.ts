import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { getBrandConfigForSalesChannels } from "../brand-config"
import { LAUNCH_FEES } from "../fee-preview"
import type { CartDeliveryQuote } from "../delivery/cart"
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
 * when the checkout is grouped. The fee rule is the launch rule (PRD §5 Seller
 * fees) until the commission engine (#119) stores rules per category.
 */
export const FEE_RULE = "launch-2026-12"
const DEFAULT_RETURN_WINDOW_DAYS = 3

export type TermsFor = { order_id: string; seller_id: string | null }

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
      return {
        order_id: o.order_id,
        order_group_id: input.group_id,
        seller_id: o.seller_id,
        fee_rule: FEE_RULE,
        commission_percent: LAUNCH_FEES.commission_rate * 100,
        fixed_fee: LAUNCH_FEES.fixed_fee,
        fee_gst_percent: LAUNCH_FEES.gst_on_fees * 100,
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
