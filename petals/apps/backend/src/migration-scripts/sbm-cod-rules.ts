import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { BRAND_CONFIG_MODULE } from "../modules/brand-config"
import type BrandConfigModuleService from "../modules/brand-config/service"
import { DEFAULT_COD_RULES } from "../lib/cod"
import { SBM_BRAND_CONFIG } from "../lib/sbm-channel"

/**
 * Board #89: cash on delivery starts with a ₹49 fee and a ₹5,000 order limit
 * (decided 22 Dec 2026), both editable in admin (Settings → Brands). Only
 * fills empty rules, so admin edits are never overwritten. COD itself stays
 * off until it is switched on there. Runs after sbm-brand-config.
 */
export default async function sbmCodRules({ container }: { container: MedusaContainer }) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const brandConfigs: BrandConfigModuleService = container.resolve(BRAND_CONFIG_MODULE)
  const [config] = await brandConfigs.listBrandConfigs({ handle: SBM_BRAND_CONFIG.handle }, { select: ["id", "cod_rules"] })
  if (!config) {
    logger.warn(`COD rules skipped: no "${SBM_BRAND_CONFIG.handle}" brand config yet.`)
    return
  }
  if (config.cod_rules && Object.keys(config.cod_rules).length) return
  await brandConfigs.updateBrandConfigs({ id: config.id, cod_rules: DEFAULT_COD_RULES as unknown as Record<string, unknown> })
  logger.info("Set cash on delivery rules for Selected by Mike: ₹49 fee, ₹5,000 limit.")
}
