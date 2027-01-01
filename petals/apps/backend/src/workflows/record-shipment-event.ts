import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse, when } from "@medusajs/framework/workflows-sdk"
import {
  acquireLockStep,
  cancelOrderFulfillmentWorkflow,
  createOrderFulfillmentWorkflow,
  createOrderShipmentWorkflow,
  emitEventStep,
  markOrderFulfillmentAsDeliveredWorkflow,
  releaseLockStep,
} from "@medusajs/medusa/core-flows"
import { ORDER_GROUP_MODULE } from "../modules/order-group"
import type OrderGroupModuleService from "../modules/order-group/service"
import { PACKAGE_TRACKING_MODULE } from "../modules/package-tracking"
import type PackageTrackingModuleService from "../modules/package-tracking/service"
import { planShipmentEvent, shipmentPatch, type ShipmentEventInput, type ShipmentPlan } from "../lib/shipping/package-shipment"

/*
 * One delivery event for a package (#91, lifecycles §2, §3), from our team
 * (manual provider) or later a provider's webhook. Under the bag's lock (the
 * one cancellations and the order split take), from a fresh read:
 * 1. plan: is the move allowed? (rejected otherwise); a repeated event is a no-op;
 * 2. record: the shipment row's status moves only if it is still what was
 *    read (compare and set), and the event is appended (unique idempotency key);
 * 3. keep Medusa in step: shipped → fulfil (if not packed yet) and create the
 *    shipment with the courier label (shipment.created: shipped email #46);
 *    delivered → mark the fulfilment delivered (delivery.created: email).
 * A failure in 3 undoes 2. Then `sbm.package.shipment_event` is emitted
 * (the GST invoice is issued on it when the package ships, #90).
 */

export const PACKAGE_SHIPMENT_EVENT = "sbm.package.shipment_event"

const shipmentLockKeyStep = createStep("shipment-lock-key", async (input: ShipmentEventInput, { container }) => {
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [allocation] = /^order_[A-Za-z0-9]{1,60}$/.test(input.order_id ?? "") ? await groups.listPaymentAllocations({ order_id: input.order_id }, { relations: ["order_group"] }) : []
  if (!allocation?.order_group) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not a package of a grouped order.")
  return new StepResponse(allocation.order_group.cart_id as string)
})

const shipmentPlanStep = createStep("shipment-plan", async (input: ShipmentEventInput, { container }) => {
  return new StepResponse(await planShipmentEvent(container as MedusaContainer, input))
})

type Recorded = { shipment_id: string; event_id: string | null; created: boolean; previous: Record<string, unknown> | null }

const shipmentRecordStep = createStep(
  "shipment-record",
  async (plan: ShipmentPlan, { container }) => {
    const svc = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
    if (plan.duplicate) return new StepResponse({ shipment_id: plan.shipment_id!, event_id: null, created: false, previous: null } as Recorded, null)
    let shipmentId = plan.shipment_id
    let created = false
    let previous: Record<string, unknown> | null = null
    if (!shipmentId) {
      try {
        const row = await svc.createPackageShipments({
          order_id: plan.order_id,
          seller_id: plan.seller_id,
          provider: plan.provider,
          courier_name: plan.details.courier_name,
          awb: plan.details.awb,
          tracking_url: plan.details.tracking_url || null,
          package_status: plan.to,
          // Booked only (EC-309): it ships when the courier picks it up.
          shipped_at: plan.to === "shipped" ? new Date(plan.occurred_at) : null,
          last_event_at: new Date(plan.occurred_at),
        } as any)
        shipmentId = row.id
        created = true
      } catch {
        // The unique index: someone shipped it at the same moment.
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This package has just been marked shipped. Refresh to see it.")
      }
    } else {
      const [row] = await svc.listPackageShipments({ id: shipmentId }, { take: 1 })
      const patch = shipmentPatch(plan, Number(row?.attempts ?? 0))
      previous = Object.fromEntries(Object.keys(patch).map((k) => [k, (row as Record<string, unknown> | undefined)?.[k] ?? null]))
      const updated = await svc.updatePackageShipments({ selector: { id: shipmentId, package_status: plan.from }, data: patch as any })
      if (!updated.length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This package has just changed. Refresh to see it.")
    }
    let eventId: string | null = null
    try {
      const ev = await svc.createShipmentEvents({
        package_shipment_id: shipmentId,
        order_id: plan.order_id,
        provider: plan.provider,
        awb: plan.details.awb,
        event: plan.event,
        raw_code: plan.raw_code,
        status_before: plan.from,
        status_after: plan.to,
        ndr_reason: plan.ndr_reason,
        note: plan.note,
        occurred_at: new Date(plan.occurred_at),
        actor_type: plan.actor_type,
        actor_id: plan.actor_id,
        idempotency_key: plan.idempotency_key,
      } as any)
      eventId = ev.id
    } catch (e) {
      // Put the row back before failing (this step's own compensation doesn't run when it throws).
      if (created) await svc.deletePackageShipments([shipmentId!])
      else if (previous) await svc.updatePackageShipments({ id: shipmentId!, ...previous } as any)
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This event was already recorded.")
    }
    const done: Recorded = { shipment_id: shipmentId!, event_id: eventId, created, previous }
    return new StepResponse(done, done)
  },
  async (done, { container }) => {
    if (!done) return
    const svc = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
    if (done.event_id) await svc.deleteShipmentEvents([done.event_id])
    if (done.created) await svc.deletePackageShipments([done.shipment_id])
    else if (done.previous) await svc.updatePackageShipments({ id: done.shipment_id, ...done.previous } as any)
  }
)

/** Last step that can fail: makes Medusa's fulfilment match. Undoes its own fulfilment if the shipment fails. */
const shipmentMedusaSyncStep = createStep("shipment-medusa-sync", async ({ plan, recorded }: { plan: ShipmentPlan; recorded: Recorded }, { container }) => {
  if (!plan.medusa || plan.duplicate) return new StepResponse(null)
  const svc = container.resolve(PACKAGE_TRACKING_MODULE) as PackageTrackingModuleService
  if (plan.medusa.action === "ship") {
    let ids = plan.medusa.unshipped_fulfillment_ids
    let createdId: string | null = null
    if (!ids.length) {
      const { result } = await createOrderFulfillmentWorkflow(container).run({ input: { order_id: plan.order_id, items: plan.medusa.items, no_notification: true } })
      createdId = result.id
      ids = [result.id]
    }
    try {
      const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "fulfillment", fields: ["id", "items.line_item_id", "items.quantity"], filters: { id: ids } })
      for (const f of data as Record<string, any>[]) {
        await createOrderShipmentWorkflow(container).run({
          input: {
            order_id: plan.order_id,
            fulfillment_id: f.id,
            items: ((f.items ?? []) as Record<string, any>[]).map((i) => ({ id: i.line_item_id, quantity: Number(i.quantity) })),
            // No printed label yet (manual): the tracking link stands in for it.
            labels: [{ tracking_number: plan.details.awb, tracking_url: plan.details.tracking_url, label_url: plan.details.tracking_url }],
          },
        })
      }
    } catch (e) {
      if (createdId) await cancelOrderFulfillmentWorkflow(container).run({ input: { order_id: plan.order_id, fulfillment_id: createdId, no_notification: true } }).catch(() => undefined)
      throw e
    }
    await svc.updatePackageShipments({ id: recorded.shipment_id, fulfillment_id: ids[0] } as any)
    return new StepResponse(ids)
  }
  for (const id of plan.medusa.fulfillment_ids) {
    await markOrderFulfillmentAsDeliveredWorkflow(container).run({ input: { orderId: plan.order_id, fulfillmentId: id } })
  }
  return new StepResponse(plan.medusa.fulfillment_ids)
})

export const recordShipmentEventWorkflow = createWorkflow("record-shipment-event", (input: ShipmentEventInput) => {
  const cartId = shipmentLockKeyStep(input)
  acquireLockStep({ key: cartId, timeout: 30, ttl: 120 })
  const plan = shipmentPlanStep(input)
  const recorded = shipmentRecordStep(plan)
  shipmentMedusaSyncStep({ plan, recorded })
  releaseLockStep({ key: cartId })
  const changed = transform({ plan }, ({ plan }) => !plan.duplicate)
  when({ changed }, ({ changed }) => changed).then(() => {
    const data = transform({ plan, recorded }, ({ plan, recorded }) => ({ order_id: plan.order_id, shipment_id: recorded.shipment_id, event_id: recorded.event_id, event: plan.event, status: plan.to, moved: plan.moved }))
    emitEventStep({ eventName: PACKAGE_SHIPMENT_EVENT, data })
  })
  const out = transform({ plan, recorded }, ({ plan, recorded }) => ({ order_id: plan.order_id, shipment_id: recorded.shipment_id, status: plan.to, moved: plan.moved, duplicate: plan.duplicate }))
  return new WorkflowResponse(out)
})
