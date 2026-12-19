import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createShippingOptionsWorkflow, deleteShippingOptionsWorkflow } from "@medusajs/medusa/core-flows"
import { SBM } from "../lib/sbm-channel"

export const SBM_DELIVERY_PROVIDER_ID = "sbm-delivery_sbm"

/**
 * Board #40 (ADR-006): "Standard delivery" becomes a calculated option on
 * our delivery provider, priced per seller package from the brand's delivery
 * rules, and the flat ₹99 placeholder from sales-channel-sbm is removed.
 * Runs after sales-channel-sbm (alphabetical order). Safe to run more than once.
 */
export default async function sbmDeliveryOption({ container }: { container: MedusaContainer }) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const link = container.resolve(ContainerRegistrationKeys.LINK)

  const { data: sets } = await query.graph({
    entity: "fulfillment_set",
    fields: ["id", "location.id", "service_zones.id", "service_zones.shipping_options.id", "service_zones.shipping_options.provider_id", "service_zones.shipping_options.price_type"],
    filters: { name: SBM.fulfillmentSetName },
  })
  const set = sets[0] as unknown as
    | { id: string; location?: { id: string } | null; service_zones: { id: string; shipping_options: { id: string; provider_id: string; price_type: string }[] }[] }
    | undefined
  const zone = set?.service_zones?.[0]
  if (!set || !zone) {
    logger.warn("Delivery option skipped: no Selected by Mike delivery zone yet.")
    return
  }
  const options = zone.shipping_options ?? []
  const ours = options.find((o) => o.provider_id === SBM_DELIVERY_PROVIDER_ID && o.price_type === "calculated")

  if (!ours) {
    // The location must offer our provider before an option can use it.
    if (set.location?.id) {
      const { data: providers } = await query.graph({ entity: "stock_location", fields: ["fulfillment_providers.id"], filters: { id: set.location.id } })
      const has = (providers[0] as { fulfillment_providers?: { id: string }[] } | undefined)?.fulfillment_providers?.some((p) => p.id === SBM_DELIVERY_PROVIDER_ID)
      if (!has) {
        await link.create({ [Modules.STOCK_LOCATION]: { stock_location_id: set.location.id }, [Modules.FULFILLMENT]: { fulfillment_provider_id: SBM_DELIVERY_PROVIDER_ID } })
      }
    }
    const { data: profiles } = await query.graph({ entity: "shipping_profile", fields: ["id"], filters: { type: "default" } })
    if (!profiles[0]) {
      logger.warn("Delivery option skipped: no default shipping profile.")
      return
    }
    await createShippingOptionsWorkflow(container).run({
      input: [
        {
          name: SBM.standardShipping.name,
          price_type: "calculated",
          provider_id: SBM_DELIVERY_PROVIDER_ID,
          service_zone_id: zone.id,
          shipping_profile_id: profiles[0].id,
          data: { id: "standard" },
          type: { label: SBM.standardShipping.name, description: "Each seller's package, charged by zone and weight.", code: SBM.standardShipping.code },
          rules: [
            { attribute: "enabled_in_store", value: "true", operator: "eq" },
            { attribute: "is_return", value: "false", operator: "eq" },
          ],
        },
      ],
    })
    logger.info("Created calculated \"Standard delivery\" for Selected by Mike.")
  }

  const flat = options.filter((o) => o.provider_id === "manual_manual" && o.price_type === "flat").map((o) => o.id)
  if (flat.length) {
    await deleteShippingOptionsWorkflow(container).run({ input: { ids: flat } })
    logger.info(`Removed ${flat.length} placeholder delivery option(s).`)
  }
}
