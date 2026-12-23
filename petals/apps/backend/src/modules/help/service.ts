import { InjectManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import HelpEntry from "./models/help-entry"
import HelpSearchMiss from "./models/help-search-miss"

class HelpModuleService extends MedusaService({ HelpEntry, HelpSearchMiss }) {
  /** +1 on an FAQ's open count, in one statement (no read-modify-write race). */
  @InjectManager()
  async countOpened(id: string, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<boolean> {
    const n = await ctx.manager!.getConnection().execute(
      `update help_entry set opened_count = opened_count + 1 where id = ? and kind = 'faq' and is_published = true and deleted_at is null`,
      [id],
      "run"
    )
    return Number((n as { affectedRows?: number })?.affectedRows ?? (n as { rowCount?: number })?.rowCount ?? 0) > 0
  }

  /**
   * Records a search that found nothing, counting repeats of the same query.
   * The caller has already dropped queries that look like personal data
   * (lib/help.ts). Existing terms keep counting; a new term is only added
   * while the audience has fewer than `maxRows` terms, so anonymous visitors
   * can't fill the table.
   */
  @InjectManager()
  async recordMiss(audience: "seller" | "shopper", query: string, maxRows = 500, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<void> {
    const q = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80)
    if (q.length < 3) return
    const db = ctx.manager!.getConnection()
    const affected = (n: unknown) => Number((n as { affectedRows?: number })?.affectedRows ?? (n as { rowCount?: number })?.rowCount ?? 0)
    const bumped = await db.execute(
      `update help_search_miss set count = count + 1, last_at = now(), updated_at = now() where audience = ? and query = ? and deleted_at is null`,
      [audience, q],
      "run"
    )
    if (affected(bumped) > 0) return
    await db.execute(
      `insert into help_search_miss (id, audience, query, count, last_at, created_at, updated_at)
       select ?, ?, ?, 1, now(), now(), now()
       where (select count(*) from help_search_miss where audience = ? and deleted_at is null) < ?
       on conflict (audience, query) where deleted_at is null do update set count = help_search_miss.count + 1, last_at = now(), updated_at = now()`,
      [`hsm_${crypto.randomUUID().replace(/-/g, "").slice(0, 26).toUpperCase()}`, audience, q, audience, maxRows],
      "run"
    )
  }

  /**
   * Deletes old search misses (scheduled job help-search-miss-purge): any
   * not seen for `maxAgeDays`, and one-off terms (count below `minCount`)
   * not seen for `lowCountAgeDays`. Returns how many went.
   */
  @InjectManager()
  async purgeMisses(
    { maxAgeDays = 180, lowCountAgeDays = 30, minCount = 3 }: { maxAgeDays?: number; lowCountAgeDays?: number; minCount?: number } = {},
    @MedusaContext() ctx: Context<EntityManager> = {}
  ): Promise<number> {
    const n = await ctx.manager!.getConnection().execute(
      `delete from help_search_miss where last_at < now() - make_interval(days => ?) or (count < ? and last_at < now() - make_interval(days => ?))`,
      [maxAgeDays, minCount, lowCountAgeDays],
      "run"
    )
    return Number((n as { affectedRows?: number })?.affectedRows ?? (n as { rowCount?: number })?.rowCount ?? 0)
  }
}

export default HelpModuleService
