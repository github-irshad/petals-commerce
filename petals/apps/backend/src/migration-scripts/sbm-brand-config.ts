import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { BRAND_CONFIG_MODULE } from "../modules/brand-config"
import type BrandConfigModuleService from "../modules/brand-config/service"
import { SBM, SBM_BRAND_CONFIG } from "../lib/sbm-channel"

/**
 * Creates the Selected by Mike brand config and links it to the brand's sales
 * channel (board #26). Runs after sales-channel-sbm (alphabetical order).
 * Safe to run more than once.
 */
export default async function sbmBrandConfig({ container }: { container: MedusaContainer }) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const brandConfigs: BrandConfigModuleService = container.resolve(BRAND_CONFIG_MODULE)

  const { data: channels } = await query.graph({
    entity: "sales_channel",
    fields: ["id", "brand_config.id"],
    filters: { name: SBM.salesChannel.name },
  })
  const channel = channels[0] as { id: string; brand_config?: { id: string } | null } | undefined
  if (!channel) {
    logger.warn(`Brand config skipped: no "${SBM.salesChannel.name}" sales channel yet.`)
    return
  }
  if (channel.brand_config) {
    return
  }

  let [config] = await brandConfigs.listBrandConfigs({ handle: SBM_BRAND_CONFIG.handle })
  if (!config) {
    config = await brandConfigs.createBrandConfigs(SBM_BRAND_CONFIG)
  }
  await link.create({
    [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id },
    [BRAND_CONFIG_MODULE]: { brand_config_id: config.id },
  })
  logger.info(`Linked brand config "${SBM_BRAND_CONFIG.handle}" to "${SBM.salesChannel.name}".`)
}
