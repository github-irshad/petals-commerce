import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ADMIN_ACTION_EVENT, type AuditActor } from "../lib/audit/context"
import type { AdminAction } from "../lib/audit/admin-action"
import { AUDIT_LOG_MODULE } from "../modules/audit-log"
import type AuditLogModuleService from "../modules/audit-log/service"

type Data = AdminAction & AuditActor & { before?: Record<string, unknown> | null; occurred_at: string; dedupe_key: string }

/** Every admin change goes in the audit trail (#49). A failed write is tried again by the event queue. */
export default async function auditAdminAction({ event, container }: SubscriberArgs<Data>) {
  const { occurred_at, ...action } = event.data
  await (container.resolve(AUDIT_LOG_MODULE) as AuditLogModuleService).record({ ...action, kind: "admin_action", occurred_at: new Date(occurred_at) })
}

export const config: SubscriberConfig = { event: ADMIN_ACTION_EVENT }
