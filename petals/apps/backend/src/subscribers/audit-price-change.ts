import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { eventActor, PRICE_EVENTS, type CapturedPrices } from "../lib/audit/context"
import { priceSnapshot } from "../lib/audit/price-snapshot"
import { recordPriceSet } from "../lib/audit/record"

/** Price changes go in the audit trail with the old and new price (#49), whoever made them. */
export default async function auditPriceChange({ event, container }: SubscriberArgs<{ id: string | string[] }>) {
  const ids = [event.data.id].flat().filter(Boolean)
  if (!ids.length) return
  const meta = (event.metadata ?? {}) as { created_at?: string | Date; audit_request?: string; audit_prices?: CapturedPrices[] }
  const about = { request: meta.audit_request, own: ids, at: meta.created_at ? new Date(meta.created_at) : new Date() }
  if (meta.audit_prices?.length) {
    for (const captured of meta.audit_prices) await recordPriceSet(container, captured.set, eventActor(event.metadata), { ...about, captured })
    return
  }
  const { setOf } = await priceSnapshot(container, ids)
  for (const set of Array.from(new Set(Array.from(setOf.values())))) await recordPriceSet(container, set, eventActor(event.metadata), about)
}

export const config: SubscriberConfig = { event: PRICE_EVENTS }
