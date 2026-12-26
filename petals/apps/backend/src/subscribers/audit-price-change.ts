import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { eventActor, PRICE_EVENTS } from "../lib/audit/context"
import { priceSetsOf, recordPriceSet } from "../lib/audit/record"

/** Price changes go in the audit trail with the old and new price (#49), whoever made them. */
export default async function auditPriceChange({ event, container }: SubscriberArgs<{ id: string | string[] }>) {
  const ids = [event.data.id].flat().filter(Boolean)
  if (!ids.length) return
  const at = (event.metadata as { created_at?: string | Date } | undefined)?.created_at
  for (const set of await priceSetsOf(container, ids)) await recordPriceSet(container, set, eventActor(event.metadata), at ? new Date(at) : new Date())
}

export const config: SubscriberConfig = { event: PRICE_EVENTS }
