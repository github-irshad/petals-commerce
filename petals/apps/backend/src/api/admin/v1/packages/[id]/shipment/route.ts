import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { z } from "@medusajs/framework/zod"
import { adminShipmentView, type AdminShipPackage } from "../../../../../../lib/shipping/package-shipment"
import { recordShipmentEventWorkflow } from "../../../../../../workflows/record-shipment-event"

/**
 * GET /admin/v1/packages/:id/shipment (#91): the package's courier, AWB,
 * tracking link and status, its delivery events (newest first) and the
 * steps our team can take now. An ungrouped order or checkout record is a 404.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const view = await adminShipmentView(req.scope, req.params.id)
  if (!view) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not a package of a grouped order.")
  res.json({ shipment: view })
}

/**
 * POST /admin/v1/packages/:id/shipment (#91): our team marks the package
 * shipped (manual provider) with the courier name, AWB and https tracking
 * link. Creates the Medusa fulfilment and shipment (the shopper gets the
 * shipped email). Refused once shipped, for a
 * cancelled package, or with a courier the PIN-code rules avoid (#117)
 * unless `ignore_courier_rule` confirms it already has the parcel.
 */
export async function POST(req: AuthenticatedMedusaRequest<z.infer<typeof AdminShipPackage>>, res: MedusaResponse) {
  const { courier_name, awb, tracking_url, occurred_at, note, ignore_courier_rule } = req.validatedBody
  await recordShipmentEventWorkflow(req.scope).run({
    input: { order_id: req.params.id, event: "picked_up", provider: "manual", details: { courier_name, awb, tracking_url }, occurred_at: occurred_at ?? null, note: note ?? null, ignore_courier_rule, actor_type: "admin", actor_id: req.auth_context.actor_id },
  })
  res.json({ shipment: await adminShipmentView(req.scope, req.params.id) })
}
