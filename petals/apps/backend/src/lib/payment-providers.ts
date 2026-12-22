import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateRegionsWorkflow } from "@medusajs/medusa/core-flows"
import { INDIA } from "./india-tax"

export const RAZORPAY_PROVIDER_ID = "pp_razorpay_razorpay"

/**
 * Offers Razorpay in the India region when it is configured (#41). Safe to
 * run more than once; does nothing without Razorpay keys. If keys are added
 * after setup, run `npx medusa exec ./src/scripts/enable-razorpay.ts` (or tick
 * Razorpay under Settings → Regions → India in admin).
 */
export async function enableRazorpayInIndia(container: MedusaContainer): Promise<boolean> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data: providers }, { data: regions }] = await Promise.all([
    query.graph({ entity: "payment_provider", fields: ["id", "is_enabled"], filters: { id: RAZORPAY_PROVIDER_ID } }),
    query.graph({ entity: "region", fields: ["id", "payment_providers.id"], filters: { name: INDIA.regionName } }),
  ])
  const region = regions[0] as { id: string; payment_providers?: ({ id: string } | null)[] } | undefined
  if (!providers[0] || !region) return false
  const ids = (region.payment_providers ?? []).map((p) => p?.id).filter((id): id is string => !!id)
  if (ids.includes(RAZORPAY_PROVIDER_ID)) return true
  await updateRegionsWorkflow(container).run({ input: { selector: { id: region.id }, update: { payment_providers: [...ids, RAZORPAY_PROVIDER_ID] } } })
  container.resolve(ContainerRegistrationKeys.LOGGER).info("Razorpay is now offered in the India region.")
  return true
}

/** Medusa's built-in "manual" provider: completes orders without taking any money. */
export const MANUAL_PROVIDER_ID = "pp_system_default"

/**
 * Manual payments are for development and tests only. Allowed when
 * MANUAL_PAYMENTS=true, or when it isn't set and we are not in production.
 */
export function manualPaymentsAllowed(): boolean {
  const flag = process.env.MANUAL_PAYMENTS?.trim().toLowerCase()
  if (flag === "true") return true
  if (flag === "false") return false
  return process.env.NODE_ENV !== "production"
}
