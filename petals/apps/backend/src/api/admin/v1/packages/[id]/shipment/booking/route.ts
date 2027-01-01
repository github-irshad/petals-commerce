import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { z } from "@medusajs/framework/zod"
import type { AdminBookCourier } from "../../../../../../../lib/shipping/booking"
import { adminShipmentView, loadShipment } from "../../../../../../../lib/shipping/package-shipment"
import { recordShipmentEventWorkflow } from "../../../../../../../workflows/record-shipment-event"

/**
 * POST /admin/v1/packages/:id/shipment/booking (EC-309): books a courier and
 * its pickup for a packed package. With a real account this costs money, so
 * only our team does it, one package at a time. Booking again after a
 * failure goes on from where it stopped.
 */
export async function POST(req: AuthenticatedMedusaRequest<z.infer<typeof AdminBookCourier>>, res: MedusaResponse) {
  await recordShipmentEventWorkflow(req.scope).run({
    input: { order_id: req.params.id, event: "pickup_scheduled", provider: req.validatedBody.provider, actor_type: "admin", actor_id: req.auth_context.actor_id },
  })
  res.json({ shipment: await adminShipmentView(req.scope, req.params.id) })
}

/** DELETE /admin/v1/packages/:id/shipment/booking: cancels the courier before pickup, so the box can be corrected or booked again. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const shipment = await loadShipment(req.scope, req.params.id)
  if (!shipment) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No courier is booked for this package.")
  await recordShipmentEventWorkflow(req.scope).run({
    input: { order_id: req.params.id, event: "cancelled_by_courier", raw_code: "cancelled_by_us", provider: shipment.provider, actor_type: "admin", actor_id: req.auth_context.actor_id },
  })
  res.json({ shipment: await adminShipmentView(req.scope, req.params.id) })
}
