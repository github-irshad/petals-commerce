import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { PRICE_HISTORY_MODULE } from "../modules/price-history"
import type PriceHistoryModuleService from "../modules/price-history/service"
import type { Offer } from "./price-periods"

/**
 * Notes every variant whose price on the shop differs from the one last
 * written down (#280). Looks at the prices themselves, not at what an event
 * says, so it can run at any time and catches sales that start or end by date.
 * Prices are picked as Medusa does: an override list's price replaces the
 * seller's own, a sale list's price counts when it is lower.
 */
export async function recordPriceHistory(container: MedusaContainer, at = new Date()): Promise<number> {
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { rows } = await knex.raw(
    `with offered as (
      select pv.id as variant_id,
             min(pr.amount) filter (where pr.price_list_id is null) as base,
             min(pr.amount) filter (where pl.type = 'override') as override,
             min(pr.amount) filter (where pl.type = 'sale') as sale
      from product p
      join product_variant pv on pv.product_id = p.id and pv.deleted_at is null
      join product_variant_price_set pvps on pvps.variant_id = pv.id and pvps.deleted_at is null
      join price pr on pr.price_set_id = pvps.price_set_id and pr.deleted_at is null
                   and pr.currency_code = 'inr' and coalesce(pr.rules_count, 0) = 0 and coalesce(pr.min_quantity, 1) <= 1
      left join price_list pl on pl.id = pr.price_list_id
      where p.deleted_at is null and p.status = 'published'
        and (pr.price_list_id is null or (pl.deleted_at is null and pl.status = 'active' and coalesce(pl.rules_count, 0) = 0
             and (pl.starts_at is null or pl.starts_at <= ?) and (pl.ends_at is null or pl.ends_at > ?)))
      group by pv.id
    ),
    now_offered as (
      select variant_id, least(coalesce(override, base), sale) as amount, coalesce(sale < coalesce(override, base), false) as on_sale from offered
    )
    select coalesce(o.variant_id, pp.variant_id) as variant_id, o.amount, coalesce(o.on_sale, false) as on_sale
    from now_offered o
    full join (select * from price_period where to_at is null and deleted_at is null) pp on pp.variant_id = o.variant_id
    where o.amount is distinct from pp.amount or o.on_sale is distinct from pp.on_sale`,
    [at, at]
  )
  if (!rows.length) return 0
  const offers: Offer[] = rows.map((r: Record<string, any>) => ({ variant_id: r.variant_id, amount: r.amount === null ? null : Number(r.amount), on_sale: r.on_sale }))
  return (container.resolve(PRICE_HISTORY_MODULE) as PriceHistoryModuleService).recordOffers(offers, at)
}

/** The old prices a product's sale prices may show, by variant. `price` is the sale price it belongs to. */
export async function wasPrices(container: MedusaContainer, variantIds: string[]): Promise<Record<string, { price: number; was: number }>> {
  if (!variantIds.length) return {}
  const rows = await (container.resolve(PRICE_HISTORY_MODULE) as PriceHistoryModuleService).listPricePeriods(
    { variant_id: variantIds, to_at: null, prior_amount: { $ne: null } } as never,
    { select: ["variant_id", "amount", "prior_amount"], take: variantIds.length }
  )
  return Object.fromEntries(rows.map((r) => [r.variant_id, { price: Number(r.amount), was: Number(r.prior_amount) }]))
}
