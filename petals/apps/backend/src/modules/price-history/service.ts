import { InjectManager, InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import { nextPeriod, type Offer, type Period } from "../../lib/price-periods"
import PricePeriod from "./models/price-period"

class PriceHistoryModuleService extends MedusaService({ PricePeriod }) {
  /** Closes the open rows that no longer match and opens the new ones, all or nothing. `offers` were read at `at`. */
  @InjectManager()
  async recordOffers(offers: Offer[], at: Date, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<number> {
    return this.recordOffers_(offers, at, ctx)
  }

  @InjectTransactionManager()
  protected async recordOffers_(offers: Offer[], at: Date, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<number> {
    if (!offers.length) return 0
    // One writer at a time: the job and several events can see the same change.
    await ctx.transactionManager!.execute("select pg_advisory_xact_lock(hashtext('sbm-price-history'))", [], "all")
    const rows = await this.listPricePeriods({ variant_id: offers.map((o) => o.variant_id) }, { take: null as never, order: { from_at: "ASC" } }, ctx)
    const close: { id: string; to_at: Date }[] = []
    const open: Record<string, unknown>[] = []
    for (const offer of offers) {
      const history: Period[] = rows
        .filter((r) => r.variant_id === offer.variant_id)
        .map((r) => ({ id: r.id, amount: Number(r.amount), on_sale: r.on_sale, from: new Date(r.from_at), to: r.to_at ? new Date(r.to_at) : null }))
      const plan = nextPeriod(history, offer, at)
      if (plan.close) close.push({ id: plan.close, to_at: at })
      if (plan.open) open.push({ variant_id: offer.variant_id, ...plan.open, from_at: at })
    }
    if (close.length) {
      await this.updatePricePeriods(close as never, ctx)
      // Written before the new rows: only one row per variant may be open.
      await ctx.transactionManager!.flush()
    }
    if (open.length) await this.createPricePeriods(open as never, ctx)
    return close.length + open.length
  }
}

export default PriceHistoryModuleService
