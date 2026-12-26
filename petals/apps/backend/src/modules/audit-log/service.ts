import { createHash } from "node:crypto"
import { InjectManager, InjectTransactionManager, MedusaContext, MedusaService } from "@medusajs/framework/utils"
import type { Context } from "@medusajs/framework/types"
import type { EntityManager } from "@medusajs/framework/mikro-orm/knex"
import { planPrices, type RememberedPrice, type SeenPrice } from "../../lib/audit/prices"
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
type TakenPrices = { prices: SeenPrice[]; taken_at: Date }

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
   * is only remembered: a new product's first price isn't a change. The
   * prices are read before this, never inside it: a second connection taken
   * while holding this one runs the pool dry when many prices change at once.
   * `own` are the price ids the event is about;
   * only those are logged under its name (planPrices).
   */
  @InjectManager()
  async recordPrices(priceSetId: string, taken: TakenPrices, event: PriceEvent, { request, own }: { request?: string; own?: string[] } = {}, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<number> {
    return this.recordPrices_(priceSetId, taken, event, { request, own }, ctx)
  }

  @InjectTransactionManager()
  protected async recordPrices_(priceSetId: string, taken: TakenPrices, event: PriceEvent, { request, own }: { request?: string; own?: string[] } = {}, @MedusaContext() ctx: Context<EntityManager> = {}): Promise<number> {
    // One at a time per price set, or two events would log the same change.
    await ctx.transactionManager!.execute("select pg_advisory_xact_lock(hashtext(?))", [`sbm-audit-price:${priceSetId}`], "all")
    const { prices: now, taken_at } = taken
    const seen = await this.listAuditPrices({ price_set_id: priceSetId }, { take: null as never }, ctx)
    const plan = planPrices(seen as unknown as RememberedPrice[], now, taken_at, own ?? null)
    let changes = plan.changes.map((c) => ({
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
    if (seen.length) await this.deleteAuditPrices(seen.map((s) => s.id), ctx)
    // An emptied set keeps a marker, so a price added later still counts as a change.
    const keep: RememberedPrice[] = plan.remember.length ? plan.remember : [{ price_id: "", slot: "", value: {}, seen_at: taken_at }]
    await this.createAuditPrices(keep.map((p) => ({ price_set_id: priceSetId, price_id: p.price_id, slot: p.slot, value: p.value, seen_at: p.seen_at })) as never, ctx)
    return changes.length
  }
}

export default AuditLogModuleService
