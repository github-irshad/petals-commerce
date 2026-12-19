import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { BRAND_CONFIG_MODULE } from "../modules/brand-config"
import type BrandConfigModuleService from "../modules/brand-config/service"
import { DEFAULT_SHIPPING_RULES } from "../lib/delivery/rules"
import { SBM_BRAND_CONFIG } from "../lib/sbm-channel"

/**
 * Board #87: starting delivery rules (zones, weight slabs, transit days) for
 * Selected by Mike. PLACEHOLDER rates: set them in admin (Settings → Brands
 * → Delivery charges) against real courier costs before launch. Only fills
 * empty rules, so admin edits are never overwritten. Runs after
 * sbm-brand-config (alphabetical order).
 */
export default async function sbmDeliveryRules({ container }: { container: MedusaContainer }) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const brandConfigs: BrandConfigModuleService = container.resolve(BRAND_CONFIG_MODULE)
  const [config] = await brandConfigs.listBrandConfigs({ handle: SBM_BRAND_CONFIG.handle }, { select: ["id", "shipping_rules"] })
  if (!config) {
    logger.warn(`Delivery rules skipped: no "${SBM_BRAND_CONFIG.handle}" brand config yet.`)
    return
  }
  if (config.shipping_rules && Object.keys(config.shipping_rules).length) return
  await brandConfigs.updateBrandConfigs({ id: config.id, shipping_rules: DEFAULT_SHIPPING_RULES as unknown as Record<string, unknown> })
  logger.info("Set placeholder delivery rules for Selected by Mike: edit them in admin before launch.")
}
