import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { PACKAGE_TRACKING_MODULE } from "../../modules/package-tracking"
import type PackageTrackingModuleService from "../../modules/package-tracking/service"
import { recordShipmentEventWorkflow } from "../../workflows/record-shipment-event"
import { loadShipment, type ShipmentEventInput } from "./package-shipment"
import type { TrackingUpdate } from "./provider"
import { shippingProvider } from "./registry"
import { EVENT_STATUS } from "./status"

export const COURIER_UPDATE_EVENT = "sbm.courier.update"
export type CourierUpdate = TrackingUpdate & { provider: string }

/**
 * Applies a courier's tracking message (EC-309). Messages can repeat, come
 * late or skip steps, and each carries the whole history: steps older than
 * the last one applied are passed over, a repeated step is recorded once, and
 * a step that would move the package backwards is refused by the lifecycle.
 */
export async function applyCourierUpdate(container: MedusaContainer, update: CourierUpdate): Promise<number> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const svc = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
  const [shipment] = await svc.listPackageShipments({ provider: update.provider, awb: update.awb }, { take: 1 })
  if (!shipment) {
    logger.info(`${update.provider}: tracking for a parcel we don't have.`)
    return 0
  }
  const [last] = await svc.listShipmentEvents({ order_id: shipment.order_id, awb: update.awb, actor_type: "provider" }, { order: { occurred_at: "DESC" }, take: 1, select: ["occurred_at"] })
  if (update.unknown?.length) logger.warn(`${update.provider}: status ${update.unknown.join(", ")} for ${shipment.order_id} has no meaning for us; nothing changed.`)
  const since = last ? new Date(last.occurred_at).toISOString() : ""
  const provider = shippingProvider(update.provider)
  let applied = 0
  const apply = async (step: Pick<ShipmentEventInput, "event" | "raw_code" | "occurred_at" | "ndr_reason" | "attention">) => {
    try {
      const { result } = await recordShipmentEventWorkflow(container).run({ input: { ...step, order_id: shipment.order_id, provider: provider.id, actor_type: "provider", actor_id: null } })
      if (!result.duplicate) applied++
    } catch (e) {
      // Not a move from here (a late or repeated scan): expected. Anything else is a fault.
      if ((e as MedusaError).type !== MedusaError.Types.NOT_ALLOWED) throw e
      logger.debug(`${provider.id} ${step.event} for ${shipment.order_id} passed over: ${(e as Error).message}`)
    }
  }
  for (const s of update.steps) {
    const known = provider.normalise(s.raw_code)
    if (!known || s.occurred_at < since) continue
    // No pickup scan, but it is on its way: it was picked up by now (Medusa ships it, the shopper is told).
    const before = (await loadShipment(container, shipment.order_id))?.package_status
    if (before === "ready_to_ship" && known.event !== "needs_attention" && !["ready_to_ship", "shipped"].includes(EVENT_STATUS[known.event])) await apply({ event: "picked_up", raw_code: known.raw_code, occurred_at: s.occurred_at })
    await apply({ event: known.event, raw_code: known.raw_code, occurred_at: s.occurred_at, ndr_reason: s.ndr_reason, attention: known.attention })
  }
  return applied
}
