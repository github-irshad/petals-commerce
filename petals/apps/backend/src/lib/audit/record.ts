import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { AUDIT_LOG_MODULE } from "../../modules/audit-log"
import type AuditLogModuleService from "../../modules/audit-log/service"
import { SYSTEM_ACTOR, type AuditActor, type CapturedPrices } from "./context"
import { pricesOf } from "./price-snapshot"
import { diffPrices, seenPrice, type SeenPrice } from "./prices"

/* Writes price changes and refunds to the audit trail (#49). Used by the subscribers and the daily catch-up. */

const audit = (container: MedusaContainer) => container.resolve(AUDIT_LOG_MODULE) as AuditLogModuleService
/** The variant a price set belongs to; otherwise (delivery, a removed variant) the set itself. */
async function entityOf(container: MedusaContainer, priceSetId: string) {
  const { data } = await container
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({ entity: "product_variant_price_set", fields: ["variant_id"], filters: { price_set_id: priceSetId } })
  const variant = (data[0] as { variant_id?: string } | undefined)?.variant_id
  return variant ? { entity_type: "variant", entity_id: variant } : { entity_type: "price_set", entity_id: priceSetId }
}

/** Logs what changed in a price set: from the prices captured with the event, or as they are now. */
export async function recordPriceSet(container: MedusaContainer, priceSetId: string, actor: AuditActor, { captured, request, own, at = new Date() }: { captured?: CapturedPrices; request?: string; own?: string[]; at?: Date } = {}) {
  const entity = await entityOf(container, priceSetId)
  const load = captured
    ? async () => ({ prices: captured.prices, taken_at: new Date(captured.taken_at) })
    : async () => {
        const taken_at = new Date()
        return { prices: (await pricesOf(container, { price_set_id: priceSetId })).map(seenPrice), taken_at }
      }
  return audit(container).recordPrices(priceSetId, load, { ...actor, ...entity, occurred_at: at }, { request, own })
}

/** A change this recent may still have its event on the way; the next daily run looks again. */
const EVENT_GRACE_MS = 15 * 60_000

/**
 * Compares every price with what was last seen. The first run remembers
 * today's prices; the daily run logs any change whose event was lost or
 * never sent, as "system".
 */
export async function syncAllPrices(container: MedusaContainer, { page = 200, grace = EVENT_GRACE_MS } = {}) {
  const pricing = container.resolve(Modules.PRICING)
  let changed = 0
  let after = ""
  for (;;) {
    const sets = await pricing.listPriceSets({ id: { $gt: after } } as never, { select: ["id"], take: page, order: { id: "ASC" } })
    if (!sets.length) return changed
    after = sets[sets.length - 1].id
    const ids = sets.map((s) => s.id)
    const [prices, seen] = await Promise.all([pricesOf(container, { price_set_id: ids }), audit(container).listAuditPrices({ price_set_id: ids }, { take: null as never })])
    for (const id of ids) {
      const now = prices.filter((p) => p.price_set_id === id).map(seenPrice)
      if (prices.some((p) => p.price_set_id === id && p.updated_at && Date.now() - new Date(p.updated_at).getTime() < grace)) continue
      const before = seen.filter((p) => p.price_set_id === id) as unknown as SeenPrice[]
      if (before.length ? diffPrices(before, now).length : now.length) changed += await recordPriceSet(container, id, SYSTEM_ACTOR)
    }
  }
}

type Refund = { id: string; amount: unknown; status?: string; note?: string | null; created_by?: string | null; created_at: string | Date; payment?: { id: string; currency_code: string; provider_id: string } | null }
const REFUND_FIELDS = ["id", "amount", "status", "note", "created_at", "payment.id", "payment.currency_code", "payment.provider_id"]

/** Logs a refund once the payment provider has accepted it. */
async function recordRefund(container: MedusaContainer, r: Refund, actor: AuditActor) {
  if (r.status && r.status !== "succeeded") return
  await audit(container).record({
    ...actor,
    kind: "refund",
    action: "refund.made",
    entity_type: "refund",
    entity_id: r.id,
    // Our own refunds carry "cancellation pcan_…" or "return pret_…" as the note; anything typed by hand stays in Medusa.
    after: { amount: Number(r.amount), currency_code: r.payment?.currency_code ?? null, payment_id: r.payment?.id ?? null, provider: r.payment?.provider_id ?? null, ...(/^(cancellation|return) [a-z]+_\w+$/.test(r.note ?? "") ? { for: r.note } : {}) },
    dedupe_key: `refund:${r.id}`,
    occurred_at: new Date(r.created_at),
  })
}

async function refunds(container: MedusaContainer, filters: Record<string, unknown>) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "refund", fields: REFUND_FIELDS, filters })
  return data as unknown as Refund[]
}

export async function recordRefunds(container: MedusaContainer, ids: string[], actor: AuditActor) {
  for (const r of await refunds(container, { id: ids })) await recordRefund(container, r, actor)
}

/** Refunds of the last week whose event was lost. */
export async function catchUpRefunds(container: MedusaContainer, now = new Date()) {
  const rows = await refunds(container, { created_at: { $gte: new Date(now.getTime() - 7 * 86_400_000) } })
  if (!rows.length) return 0
  const known = await audit(container).listAuditEvents({ dedupe_key: rows.map((r) => `refund:${r.id}`) }, { select: ["dedupe_key"], take: rows.length })
  const seen = new Set(known.map((k) => k.dedupe_key))
  const missing = rows.filter((r) => !seen.has(`refund:${r.id}`) && (!r.status || r.status === "succeeded"))
  for (const r of missing) await recordRefund(container, r, SYSTEM_ACTOR)
  return missing.length
}
