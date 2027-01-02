import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { batchLinkProductsToCategoryWorkflow, createProductCategoriesWorkflow } from "@medusajs/medusa/core-flows"
import { CATEGORIES } from "../lib/catalogue"
import { ATTRIBUTE_SET_MODULE } from "../modules/attribute-set"
import sbmCatalogueStructure from "./sbm-catalogue-structure"
import sbmShopNavigation from "./sbm-shop-navigation"

/**
 * EC-334: an older database has nine categories side by side. This puts them
 * under Women, Men and Hair and skin. Records move and keep their id, so
 * category fees and the admin's switches stay with them. What doesn't say who
 * it is for (ethnic wear, footwear, bags, accessories) goes in both Women and
 * Men; the admin can take a product out of one. Every step checks what is
 * there first, so it can run again after a failure. On a new database it
 * changes nothing. Runs after sbm-shop-navigation (alphabetical order).
 */
const SPLIT = ["ethnic-wear", "footwear", "bags", "accessories"]
const OLD_NAMES: Record<string, string> = { "womens-wear": "Women's wear", "mens-wear": "Men's wear" }

type Category = { id: string; name: string; handle: string; parent_category_id: string | null; rank: number; metadata: Record<string, unknown> | null; products?: { id: string }[]; attribute_set?: { id: string } | null }

export default async function sbmShopTwoLevels({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const catalogue = container.resolve(Modules.PRODUCT)
  const find = async (handle: string) => {
    const { data } = await query.graph({ entity: "product_category", fields: ["id", "name", "handle", "parent_category_id", "rank", "metadata", "products.id", "attribute_set.id"], filters: { handle } })
    return data[0] as unknown as Category | undefined
  }
  const seed = (handle: string) => CATEGORIES.find((c) => c.handle === handle)!
  const put = async (categoryId: string, products: Category["products"], remove = false) => {
    const ids = (products ?? []).map((p) => p.id)
    if (ids.length) await batchLinkProductsToCategoryWorkflow(container).run({ input: { id: categoryId, ...(remove ? { remove: ids } : { add: ids }) } })
  }

  // 1. Women's wear and Men's wear become the main categories, unless the admin chose another name.
  for (const [handle, oldName] of Object.entries(OLD_NAMES)) {
    const main = await find(handle)
    if (main?.name === oldName) await catalogue.updateProductCategories(main.id, { name: seed(handle).name })
  }
  const women = await find("womens-wear")
  const men = await find("mens-wear")

  // 2. Each shared category gets a copy under Men first, then moves under Women.
  for (const handle of SPLIT) {
    const old = await find(handle)
    if (!old || old.parent_category_id || !women || !men) continue
    let copy = await find(`mens-${handle}`)
    if (!copy) {
      const { result } = await createProductCategoriesWorkflow(container).run({
        input: { product_categories: [{ name: old.name, handle: `mens-${handle}`, is_active: true, parent_category_id: men.id, metadata: old.metadata?.nav_hidden === true ? { nav_hidden: true } : undefined }] },
      })
      copy = result[0] as unknown as Category
    }
    await put(copy.id, old.products)
    await catalogue.updateProductCategories(old.id, { handle: `womens-${handle}`, parent_category_id: women.id })
  }

  // 3. What is new: Hair and skin, Clothing, and the attribute sets of the copies.
  await sbmCatalogueStructure({ container })
  await sbmShopNavigation({ container } as ExecArgs)

  // 4. Hair care and skin care move under Hair and skin.
  const beauty = await find("hair-and-skin")
  for (const handle of ["hair-care", "skin-care"]) {
    const c = await find(handle)
    if (c && beauty && !c.parent_category_id) await catalogue.updateProductCategories(c.id, { parent_category_id: beauty.id })
  }

  // 5. Products directly in Women or Men are clothes. Sellers pick a sub-category from now on, so the main ones have no product details.
  for (const [main, clothing] of [["womens-wear", "womens-clothing"], ["mens-wear", "mens-clothing"]]) {
    const from = await find(main)
    const to = await find(clothing)
    if (!from || !to) continue
    await put(to.id, from.products)
    await put(from.id, from.products, true)
    if (from.attribute_set) {
      await link.dismiss({ [Modules.PRODUCT]: { product_category_id: from.id }, [ATTRIBUTE_SET_MODULE]: { attribute_set_id: from.attribute_set.id } })
    }
  }

  // 6. Sub-categories in the menu's order.
  for (const parent of new Set(CATEGORIES.flatMap((c) => c.parent ?? []))) {
    for (const [rank, { handle }] of CATEGORIES.filter((c) => c.parent === parent).entries()) {
      const c = await find(handle)
      if (c && c.rank !== rank) await catalogue.updateProductCategories(c.id, { rank })
    }
  }
  logger.info("Shop categories: Women, Men, and Hair and skin, each with its sub-categories.")
}
