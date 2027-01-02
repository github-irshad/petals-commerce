import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { batchLinkProductsToCategoryWorkflow, deleteProductCategoriesWorkflow } from "@medusajs/medusa/core-flows"
import { ATTRIBUTE_SETS, AUDIENCES, SUITABLE_FOR } from "../lib/catalogue"
import { ATTRIBUTE_SET_MODULE } from "../modules/attribute-set"
import type AttributeSetModuleService from "../modules/attribute-set/service"
import sbmCatalogueStructure, { addAttributeSets } from "./sbm-catalogue-structure"
import sbmShopNavigation from "./sbm-shop-navigation"

/**
 * EC-343: footwear, bags and accessories are one category each, and every
 * product says who it suits. A database where sbm-shop-two-levels had already
 * split them gets Women's and Men's back together: the original record keeps
 * its id, so category fees stay with it, and each product keeps the sides it
 * was on. A product that was never split could be for anyone, so it gets
 * both. Every step checks what is there first, so it can run again after a
 * failure. Runs after sbm-shop-two-levels (alphabetical order).
 */
type Category = { id: string; name: string; handle: string; parent_category_id: string | null; metadata: Record<string, unknown> | null; products?: { id: string }[]; category_children?: { id: string }[] }

export default async function sbmSuitableFor({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const catalogue = container.resolve(Modules.PRODUCT)
  const sets: AttributeSetModuleService = container.resolve(ATTRIBUTE_SET_MODULE)
  const find = async (handle: string) => {
    const { data } = await query.graph({ entity: "product_category", fields: ["id", "name", "handle", "parent_category_id", "metadata", "products.id", "category_children.id"], filters: { handle } })
    return data[0] as unknown as Category | undefined
  }
  const idsIn = (c?: Category) => (c?.products ?? []).filter(Boolean).map((p) => p.id)
  const both = Object.values(AUDIENCES)

  // 1. The new field, first in its set.
  const setIds = await addAttributeSets(container)
  const shared = ATTRIBUTE_SETS.filter((s) => s.attributes.some((a) => a.code === SUITABLE_FOR))
  let tagged = 0
  for (const seed of shared) {
    const attributes = await sets.listAttributes({ attribute_set_id: setIds.get(seed.handle)! })
    const field = attributes.find((a) => a.code === SUITABLE_FOR)!
    for (const a of attributes) {
      const rank = seed.attributes.findIndex((s) => s.code === a.code)
      if (rank >= 0 && a.rank !== rank) await sets.updateAttributes({ id: a.id, rank })
    }

    // 2. Who each product suits, read from the category it is in now. Before anything moves.
    const women = await find(`womens-${seed.handle}`)
    const men = await find(`mens-${seed.handle}`)
    const top = await find(seed.handle)
    const suits = new Map<string, Set<string>>()
    const add = (ids: string[], names: string[]) => ids.forEach((id) => suits.set(id, new Set([...(suits.get(id) ?? []), ...names])))
    add(idsIn(top), both)
    add(idsIn(women), [AUDIENCES["womens-wear"]])
    add(idsIn(men), [AUDIENCES["mens-wear"]])
    if (suits.size) {
      const { data } = await query.graph({ entity: "product", fields: ["id", "attribute_values.attribute_id"], filters: { id: [...suits.keys()] } })
      const done = new Set((data as unknown as { id: string; attribute_values?: ({ attribute_id: string } | null)[] }[]).filter((p) => p.attribute_values?.some((v) => v?.attribute_id === field.id)).map((p) => p.id))
      for (const [product_id, names] of suits) {
        if (done.has(product_id)) continue
        const value = await sets.createAttributeValues({ attribute_id: field.id, value: both.filter((n) => names.has(n)) as unknown as Record<string, unknown> })
        await link.create({ [Modules.PRODUCT]: { product_id }, [ATTRIBUTE_SET_MODULE]: { attribute_value_id: value.id } })
        tagged++
      }
    }

    // 3. One category again. It stays out of the menus only if the admin had switched off both.
    const parts = [top, women, men].filter((c): c is Category => !!c)
    const [keep, ...rest] = parts
    if (!keep || (keep === top && !rest.length)) continue
    const off = parts.every((c) => c.metadata?.nav_hidden === true)
    for (const c of rest) {
      const ids = idsIn(c)
      if (ids.length) {
        await batchLinkProductsToCategoryWorkflow(container).run({ input: { id: keep.id, add: ids.filter((id) => !idsIn(keep).includes(id)) } })
        await batchLinkProductsToCategoryWorkflow(container).run({ input: { id: c.id, remove: ids } })
      }
      for (const child of c.category_children ?? []) await catalogue.updateProductCategories(child.id, { parent_category_id: keep.id })
      await deleteProductCategoriesWorkflow(container).run({ input: [c.id] })
    }
    await catalogue.updateProductCategories(keep.id, { handle: seed.handle, parent_category_id: null, metadata: { ...(keep.metadata ?? {}), nav_hidden: off } })
  }

  // 4. Whatever is still missing, and its place in the menus.
  await sbmCatalogueStructure({ container })
  await sbmShopNavigation({ container } as ExecArgs)
  logger.info(`Suitable for: ${shared.map((s) => s.name).join(", ")} are one category each; set on ${tagged} products.`)
}
