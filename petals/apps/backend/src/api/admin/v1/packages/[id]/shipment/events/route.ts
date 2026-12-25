import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { z } from "@medusajs/framework/zod"
import { adminShipmentView, type AdminShipmentStep } from "../../../../../../../lib/shipping/package-shipment"
import { recordShipmentEventWorkflow } from "../../../../../../../workflows/record-shipment-event"

/**
 * POST /admin/v1/packages/:id/shipment/events (#91): the next delivery step
 * by hand (out for delivery, delivered, failed attempt with its reason,
 * RTO, back with the seller, lost or damaged). Only the moves in
 * docs/lifecycles.md §2 are allowed; anything else is a 400.
 */
export async function POST(req: AuthenticatedMedusaRequest<z.infer<typeof AdminShipmentStep>>, res: MedusaResponse) {
  const { step, ndr_reason, occurred_at, note } = req.validatedBody
  await recordShipmentEventWorkflow(req.scope).run({
    input: { order_id: req.params.id, event: step, provider: "manual", ndr_reason: ndr_reason ?? null, occurred_at: occurred_at ?? null, note: note ?? null, actor_type: "admin", actor_id: req.auth_context.actor_id },
  })
  res.json({ shipment: await adminShipmentView(req.scope, req.params.id) })
}
