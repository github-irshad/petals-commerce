import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createProductCategoriesWorkflow } from "@medusajs/medusa/core-flows"
import { ATTRIBUTE_SET_MODULE } from "../modules/attribute-set"
import type AttributeSetModuleService from "../modules/attribute-set/service"
import { ATTRIBUTE_SETS, CATEGORIES } from "../lib/catalogue"

/** The attribute sets and their attributes, each only when missing. Returns the sets' ids by handle. */
export async function addAttributeSets(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const sets: AttributeSetModuleService = container.resolve(ATTRIBUTE_SET_MODULE)
  const setIds = new Map<string, string>()
  for (const seed of ATTRIBUTE_SETS) {
    let [set] = await sets.listAttributeSets({ handle: seed.handle }, { relations: ["attributes"] })
    if (!set) {
      set = await sets.createAttributeSets({ handle: seed.handle, name: seed.name })
      logger.info(`Created attribute set "${seed.name}".`)
    }
    setIds.set(seed.handle, set.id)
    const existing = new Set((set.attributes ?? []).map((a) => a.code))
    const missing = seed.attributes.filter((a) => !existing.has(a.code))
    if (missing.length) {
      await sets.createAttributes(
        missing.map((a, i) => ({
          ...a,
          options: (a.options ?? null) as unknown as Record<string, unknown> | null,
          unit: a.unit ?? null,
          rank: seed.attributes.indexOf(a) ?? i,
          attribute_set_id: set.id,
        }))
      )
    }
  }
  return setIds
}

/**
 * Launch categories and their attribute sets (board #27). Idempotent: sets,
 * attributes and categories are matched by handle/code and only missing ones
 * are created. Runs after sbm-brand-config (alphabetical order).
 */
export default async function sbmCatalogueStructure({ container }: { container: MedusaContainer }) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const setIds = await addAttributeSets(container)

  // Categories (parents first) and their set links
  const { data: existing } = await query.graph({
    entity: "product_category",
    fields: ["id", "handle", "attribute_set.id"],
    filters: { handle: CATEGORIES.map((c) => c.handle) },
  })
  const byHandle = new Map(existing.map((c) => [c.handle, c as { id: string; attribute_set?: { id: string } | null }]))

  for (const seed of CATEGORIES) {
    let category = byHandle.get(seed.handle)
    if (!category) {
      const parentId = seed.parent ? byHandle.get(seed.parent)?.id : undefined
      const { result } = await createProductCategoriesWorkflow(container).run({
        input: {
          product_categories: [
            { name: seed.name, handle: seed.handle, is_active: true, parent_category_id: parentId ?? null },
          ],
        },
      })
      category = { id: result[0].id, attribute_set: null }
      byHandle.set(seed.handle, category)
      logger.info(`Created category "${seed.name}".`)
    }
    if (!category.attribute_set && seed.attributeSet) {
      await link.create({
        [Modules.PRODUCT]: { product_category_id: category.id },
        [ATTRIBUTE_SET_MODULE]: { attribute_set_id: setIds.get(seed.attributeSet)! },
      })
    }
  }
}
