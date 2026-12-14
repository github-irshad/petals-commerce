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

  /** Records a search that found nothing, counting repeats of the same query. */
  @InjectManager()
  async recordMiss(audience: "seller" | "shopper", query: string, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<void> {
    const q = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80)
    if (q.length < 3) return
    await ctx.manager!.getConnection().execute(
      `insert into help_search_miss (id, audience, query, count, last_at, created_at, updated_at)
       values (?, ?, ?, 1, now(), now(), now())
       on conflict (audience, query) where deleted_at is null do update set count = help_search_miss.count + 1, last_at = now(), updated_at = now()`,
      [`hsm_${crypto.randomUUID().replace(/-/g, "").slice(0, 26).toUpperCase()}`, audience, q],
      "run"
    )
  }
}

export default HelpModuleService
