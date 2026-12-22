import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { MANUAL_PROVIDER_ID, manualPaymentsAllowed } from "../lib/payment-providers"

/*
 * No unpaid orders (#176). The India region still lists Medusa's manual
 * provider (pp_system_default), which completes an order without taking
 * money. Outside development and tests a shopper may neither start a manual
 * payment session nor complete a bag that has one.
 */
const refuse = (res: MedusaResponse) =>
  res.status(400).json({ type: "not_allowed", message: "This payment method isn't available. Please pay online." })

export function noManualPaymentSession(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const body = ((req as { validatedBody?: unknown }).validatedBody ?? req.body ?? {}) as { provider_id?: unknown }
  if (!manualPaymentsAllowed() && String(body.provider_id ?? "") === MANUAL_PROVIDER_ID) return refuse(res)
  next()
}

export async function noManualPaymentCompletion(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if (manualPaymentsAllowed()) return next()
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["payment_collection.payment_sessions.provider_id", "payment_collection.payment_sessions.status"],
    filters: { id: req.params.id },
  })
  const sessions = ((data[0] as { payment_collection?: { payment_sessions?: ({ provider_id?: string } | null)[] } | null } | undefined)?.payment_collection?.payment_sessions ?? []).filter(Boolean)
  if (sessions.some((s) => s!.provider_id === MANUAL_PROVIDER_ID)) return refuse(res)
  next()
}
