import { model } from "@medusajs/framework/utils"

/**
 * One thing that happened (#49): an admin action, a price change or a
 * refund. Append-only: the database itself refuses to change or delete a
 * row (trigger in the first migration). Never holds secrets or personal
 * details: admin actions keep the names of the fields sent, not their text.
 */
const AuditEvent = model
  .define("audit_event", {
    id: model.id({ prefix: "aud" }).primaryKey(),
    kind: model.enum(["admin_action", "price", "refund"]),
    actor_type: model.enum(["admin", "seller", "customer", "system"]),
    actor_id: model.text().nullable(),
    // e.g. "admin.sellers.verification.decision", "price.changed", "refund.made"
    action: model.text(),
    entity_type: model.text().nullable(),
    entity_id: model.text().nullable(),
    before: model.json().nullable(),
    after: model.json().nullable(),
    ip: model.text().nullable(),
    user_agent: model.text().nullable(),
    // Same key = same happening, so an event delivered twice is kept once.
    dedupe_key: model.text().nullable(),
    occurred_at: model.dateTime(),
  })
  .indexes([
    { on: ["dedupe_key"], unique: true, where: "dedupe_key IS NOT NULL" },
    { on: ["entity_type", "entity_id"] },
    { on: ["entity_id"] },
    { on: ["actor_id", "occurred_at"] },
    { on: ["kind", "occurred_at"] },
    { on: ["occurred_at"] },
  ])

export default AuditEvent
