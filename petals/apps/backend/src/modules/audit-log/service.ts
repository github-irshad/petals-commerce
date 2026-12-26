import { createHash } from "node:crypto"
import { InjectManager, InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import { diffPrices, type SeenPrice } from "../../lib/audit/prices"
import AuditEvent from "./models/audit-event"
import AuditPrice from "./models/audit-price"

export type NewAuditEvent = {
  kind: "admin_action" | "price" | "refund"
  actor_type: "admin" | "seller" | "customer" | "system"
  actor_id?: string | null
  action: string
  entity_type?: string | null
  entity_id?: string | null
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
  ip?: string | null
  user_agent?: string | null
  dedupe_key?: string | null
  occurred_at: Date
}

type PriceEvent = Omit<NewAuditEvent, "kind" | "action" | "before" | "after" | "dedupe_key">
type LoadPrices = () => Promise<{ prices: SeenPrice[]; taken_at: Date }>

class AuditLogModuleService extends MedusaService({ AuditEvent, AuditPrice }) {
  /** Writes one event; a second delivery of the same one is ignored. */
  async record(event: NewAuditEvent) {
    if (event.dedupe_key) {
      const [seen] = await this.listAuditEvents({ dedupe_key: event.dedupe_key }, { select: ["id"], take: 1 })
      if (seen) return
    }
    await this.createAuditEvents(event as never)
  }

  /**
   * Compares a price set with what was last seen, logs each difference and
   * remembers the new prices, all or nothing. A set seen for the first time
   * is only remembered: a new product's first price isn't a change. `load`
   * runs under the set's lock. Prices taken before the ones last seen (two
   * changes whose events arrived the wrong way round) are logged without a
   * "before" and don't replace what is remembered.
   */
  @InjectManager()
  async recordPrices(priceSetId: string, load: LoadPrices, event: PriceEvent, request?: string, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<number> {
    return this.recordPrices_(priceSetId, load, event, request, ctx)
  }

  @InjectTransactionManager()
  protected async recordPrices_(priceSetId: string, load: LoadPrices, event: PriceEvent, request?: string, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<number> {
    // One at a time per price set, or two events would log the same change.
    await ctx.transactionManager!.execute("select pg_advisory_xact_lock(hashtext(?))", [`sbm-audit-price:${priceSetId}`], "all")
    const { prices: now, taken_at } = await load()
    const seen = await this.listAuditPrices({ price_set_id: priceSetId }, { take: null as never }, ctx)
    const late = seen.some((s) => new Date(s.seen_at).getTime() > taken_at.getTime())
    const diff = seen.length ? diffPrices(seen as unknown as SeenPrice[], now) : []
    // Late: only what this request itself set is certain.
    let changes = (late ? diff.filter((c) => c.after).map((c) => ({ ...c, before: null })) : diff).map((c) => ({
      ...event,
      kind: "price" as const,
      ...c,
      // One request sends several events about the same change.
      dedupe_key: request ? `price:${request}:${priceSetId}:${createHash("sha256").update(JSON.stringify([c.action === "price.removed", c.after ?? c.before])).digest("hex").slice(0, 32)}` : null,
    }))
    if (request && changes.length) {
      const known = await this.listAuditEvents({ dedupe_key: changes.map((c) => c.dedupe_key as string) }, { select: ["dedupe_key"], take: changes.length }, ctx)
      changes = changes.filter((c) => !known.some((k) => k.dedupe_key === c.dedupe_key))
    }
    if (changes.length) await this.createAuditEvents(changes as never, ctx)
    if (late) return changes.length
    if (seen.length) await this.deleteAuditPrices(seen.map((s) => s.id), ctx)
    // An emptied set keeps a marker, so a price added later still counts as a change.
    const keep = now.length ? now : [{ price_id: "", slot: "", value: {} }]
    await this.createAuditPrices(keep.map((p) => ({ price_set_id: priceSetId, price_id: p.price_id, slot: p.slot, value: p.value, seen_at: taken_at })) as never, ctx)
    return changes.length
  }
}

export default AuditLogModuleService
