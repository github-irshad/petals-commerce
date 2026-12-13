import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ATTRIBUTE_SET_MODULE } from "../modules/attribute-set"
import type AttributeSetModuleService from "../modules/attribute-set/service"
import { ATTRIBUTE_SETS } from "../lib/catalogue"

/**
 * Board #85: skin care and hair care need a lab test report before review.
 * Sets the flag on the attribute sets the catalogue marks (runs after
 * sbm-catalogue-structure, which creates them).
 */
export default async function sbmCatalogueLabReports({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const sets: AttributeSetModuleService = container.resolve(ATTRIBUTE_SET_MODULE)
  const handles = ATTRIBUTE_SETS.filter((s) => s.requires_lab_report).map((s) => s.handle)
  const found = await sets.listAttributeSets({ handle: handles })
  for (const set of found) {
    if (!set.requires_lab_report) await sets.updateAttributeSets({ id: set.id, requires_lab_report: true })
  }
  logger.info(`Lab report required for: ${found.map((s) => s.name).join(", ") || "none yet"}.`)
}
