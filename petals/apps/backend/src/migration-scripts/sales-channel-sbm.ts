import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createSalesChannelsWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"
import { INDIA } from "../lib/india-tax"
import { SBM } from "../lib/sbm-channel"

/**
 * Sets up the Selected by Mike brand (board #25, ADR-002): its sales channel
 * and publishable key, a default India stock location with an India delivery
 * zone, and a placeholder standard delivery option.
 *
 * Safe to run more than once: every step checks what already exists.
 * Runs after region-india-gst (alphabetical order), which creates the region.
 */
export default async function salesChannelSbm({
  container,
}: {
  container: MedusaContainer
}) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const fulfillment = container.resolve(Modules.FULFILLMENT)

  // 1. Sales channel
  const { data: channels } = await query.graph({
    entity: "sales_channel",
    fields: ["id"],
    filters: { name: SBM.salesChannel.name },
  })
  let channelId = channels[0]?.id
  if (!channelId) {
    const { result } = await createSalesChannelsWorkflow(container).run({
      input: { salesChannelsData: [{ ...SBM.salesChannel }] },
    })
    channelId = result[0].id
    logger.info(`Created sales channel "${SBM.salesChannel.name}".`)
  }

  // 2. Publishable key, scoped to that channel only
  const { data: keys } = await query.graph({
    entity: "api_key",
    fields: ["id", "token"],
    filters: { title: SBM.publishableKeyTitle, type: "publishable" },
  })
  let key: { id: string; token: string } | undefined = keys[0]
  if (!key) {
    const { result } = await createApiKeysWorkflow(container).run({
      input: {
        api_keys: [
          { title: SBM.publishableKeyTitle, type: "publishable", created_by: "" },
        ],
      },
    })
    key = result[0]
    await linkSalesChannelsToApiKeyWorkflow(container).run({
      input: { id: key.id, add: [channelId] },
    })
    // Publishable keys are public (they ship in the storefront bundle).
    logger.info(
      `Created publishable key "${SBM.publishableKeyTitle}": ${key.token}. ` +
        "Put it in petals/apps/storefront/.env.local as NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY."
    )
  }

  // 3. Store: new products go into the SBM channel by default
  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["id", "default_sales_channel_id"],
  })
  if (stores[0] && stores[0].default_sales_channel_id !== channelId) {
    await updateStoresWorkflow(container).run({
      input: {
        selector: { id: stores[0].id },
        update: { default_sales_channel_id: channelId },
      },
    })
  }

  // 4. Stock location with an India delivery zone
  const { data: locations } = await query.graph({
    entity: "stock_location",
    fields: ["id"],
    filters: { name: SBM.stockLocation.name },
  })
  if (locations[0]) {
    return
  }

  const {
    result: [location],
  } = await createStockLocationsWorkflow(container).run({
    input: { locations: [{ name: SBM.stockLocation.name, address: { ...SBM.stockLocation.address } }] },
  })
  await linkSalesChannelsToStockLocationWorkflow(container).run({
    input: { id: location.id, add: [channelId] },
  })
  await link.create({
    [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
    [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
  })

  const fulfillmentSet = await fulfillment.createFulfillmentSets({
    name: SBM.fulfillmentSetName,
    type: "shipping",
    service_zones: [
      {
        name: SBM.serviceZoneName,
        geo_zones: [{ type: "country", country_code: INDIA.countryCode }],
      },
    ],
  })
  await link.create({
    [Modules.STOCK_LOCATION]: { stock_location_id: location.id },
    [Modules.FULFILLMENT]: { fulfillment_set_id: fulfillmentSet.id },
  })

  // 5. Placeholder delivery option (per-seller charges come in board #88)
  const { data: profiles } = await query.graph({
    entity: "shipping_profile",
    fields: ["id"],
    filters: { type: "default" },
  })
  let profileId = profiles[0]?.id
  if (!profileId) {
    // Medusa normally creates this on first migrate; create it if it is missing.
    const { result } = await createShippingProfilesWorkflow(container).run({
      input: { data: [{ name: "Default Shipping Profile", type: "default" }] },
    })
    profileId = result[0].id
  }
  const { data: regions } = await query.graph({
    entity: "region",
    fields: ["id"],
    filters: { name: INDIA.regionName },
  })
  if (!regions[0]) {
    logger.warn("Skipped the delivery option: no India region yet.")
    return
  }
  await createShippingOptionsWorkflow(container).run({
    input: [
      {
        name: SBM.standardShipping.name,
        price_type: "flat",
        provider_id: "manual_manual",
        service_zone_id: fulfillmentSet.service_zones[0].id,
        shipping_profile_id: profileId,
        type: {
          label: SBM.standardShipping.name,
          description: "Delivered by the seller's courier.",
          code: SBM.standardShipping.code,
        },
        prices: [
          { currency_code: INDIA.currencyCode, amount: SBM.standardShipping.amount },
          { region_id: regions[0].id, amount: SBM.standardShipping.amount },
        ],
        rules: [
          { attribute: "enabled_in_store", value: "true", operator: "eq" },
          { attribute: "is_return", value: "false", operator: "eq" },
        ],
      },
    ],
  })
  logger.info(`Created stock location "${SBM.stockLocation.name}" with India delivery.`)
}
