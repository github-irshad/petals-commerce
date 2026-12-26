import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { eventActor, REFUND_EVENTS, REFUND_RECORDED_EVENT } from "../lib/audit/context"
import { recordRefunds } from "../lib/audit/record"
import { AUDIT_LOG_MODULE } from "../modules/audit-log"
import type AuditLogModuleService from "../modules/audit-log/service"

type Recorded = { key: string; entity_type: string; entity_id: string; after: Record<string, unknown> }

/** Refunds go in the audit trail (#49): through Medusa's payments, and the ones made outside it. */
export default async function auditRefund({ event, container }: SubscriberArgs<{ id?: string | string[] } & Partial<Recorded>>) {
  const actor = eventActor(event.metadata)
  if (event.name === REFUND_RECORDED_EVENT) {
    const { key, entity_type, entity_id, after } = event.data as Recorded
    await (container.resolve(AUDIT_LOG_MODULE) as AuditLogModuleService).record({ ...actor, kind: "refund", action: "refund.made", entity_type, entity_id, after, dedupe_key: `refund:${key}`, occurred_at: new Date() })
    return
  }
  const ids = [event.data.id ?? []].flat().filter(Boolean)
  if (ids.length) await recordRefunds(container, ids, actor)
}

export const config: SubscriberConfig = { event: [...REFUND_EVENTS, REFUND_RECORDED_EVENT] }
