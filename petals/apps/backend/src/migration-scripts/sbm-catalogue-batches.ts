import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ATTRIBUTE_SET_MODULE } from "../modules/attribute-set"
import type AttributeSetModuleService from "../modules/attribute-set/service"
import { ATTRIBUTE_SETS } from "../lib/catalogue"

/**
 * Board #110: skin care and hair care stock is counted by batch (expiry,
 * first-expiry-first-out, off sale under 6 months' shelf life). Sets the
 * flag on the attribute sets the catalogue marks; the 6 months is the
 * column default, editable per set.
 */
export default async function sbmCatalogueBatches({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const sets: AttributeSetModuleService = container.resolve(ATTRIBUTE_SET_MODULE)
  const handles = ATTRIBUTE_SETS.filter((s) => s.tracks_batches).map((s) => s.handle)
  const found = await sets.listAttributeSets({ handle: handles })
  for (const set of found) {
    if (!(set as { tracks_batches?: boolean }).tracks_batches) await sets.updateAttributeSets({ id: set.id, tracks_batches: true } as never)
  }
  logger.info(`Stock by batch for: ${found.map((s) => s.name).join(", ") || "none yet"}.`)
}
