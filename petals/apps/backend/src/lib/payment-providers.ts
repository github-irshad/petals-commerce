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
  return offerInIndia(container, RAZORPAY_PROVIDER_ID, "Razorpay")
}

/** Cash on delivery (#89) in the India region. Whether a bag may use it is decided by src/lib/cod.ts. */
export async function enableCodInIndia(container: MedusaContainer): Promise<boolean> {
  return offerInIndia(container, "pp_cod_cod", "Cash on delivery")
}

async function offerInIndia(container: MedusaContainer, providerId: string, name: string): Promise<boolean> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data: providers }, { data: regions }] = await Promise.all([
    query.graph({ entity: "payment_provider", fields: ["id", "is_enabled"], filters: { id: providerId } }),
    query.graph({ entity: "region", fields: ["id", "payment_providers.id"], filters: { name: INDIA.regionName } }),
  ])
  const region = regions[0] as { id: string; payment_providers?: ({ id: string } | null)[] } | undefined
  if (!providers[0] || !region) return false
  const ids = (region.payment_providers ?? []).map((p) => p?.id).filter((id): id is string => !!id)
  if (ids.includes(providerId)) return true
  await updateRegionsWorkflow(container).run({ input: { selector: { id: region.id }, update: { payment_providers: [...ids, providerId] } } })
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`${name} is now offered in the India region.`)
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
