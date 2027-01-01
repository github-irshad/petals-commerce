import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { COURIER_UPDATE_EVENT } from "../../../../../lib/shipping/courier-updates"
import { bookingProviders } from "../../../../../lib/shipping/registry"

/**
 * POST /hooks/v1/delivery-updates/:key (EC-309): a booking provider's
 * tracking message. Checked against the secret we share with it, then queued:
 * it waits only a few seconds for an answer. Anything genuine gets a 200,
 * also its test message and parcels we don't know.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const provider = bookingProviders().find((p) => p.courier.webhook_key === req.params.key)
  if (!provider) return res.status(404).json({ message: "Not found" })
  if (!provider.courier.isGenuine(req.headers)) return res.status(401).json({ message: "Unauthorized" })
  const update = provider.courier.readUpdate(req.body)
  if (update && (update.steps.length || update.unknown.length)) await req.scope.resolve(Modules.EVENT_BUS).emit({ name: COURIER_UPDATE_EVENT, data: { provider: provider.id, ...update } })
  res.json({ received: true })
}
