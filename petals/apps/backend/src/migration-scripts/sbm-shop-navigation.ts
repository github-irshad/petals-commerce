import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * Board #142: which categories the shop header shows, in what order and
 * with what short label. Stored on each category's metadata (`nav_rank`,
 * `nav_label`), so the admin can change it on the category page; the
 * header never hard-codes categories. Only fills in categories that have
 * no nav settings yet.
 */
const HEADER = [
  { handle: "womens-wear", label: "Women" },
  { handle: "mens-wear", label: "Men" },
  { handle: "ethnic-wear", label: "Ethnic" },
  { handle: "footwear", label: "Footwear" },
  { handle: "bags", label: "Bags" },
  { handle: "skin-care", label: "Skin care" },
]

export default async function sbmShopNavigation({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const products = container.resolve(Modules.PRODUCT)
  const found = await products.listProductCategories({ handle: HEADER.map((h) => h.handle) }, { select: ["id", "handle", "metadata"] })
  let set = 0
  for (const c of found) {
    const meta = (c.metadata ?? {}) as Record<string, unknown>
    if (meta.nav_rank !== undefined) continue
    const i = HEADER.findIndex((h) => h.handle === c.handle)
    await products.updateProductCategories(c.id, { metadata: { ...meta, nav_rank: i + 1, nav_label: HEADER[i].label } })
    set++
  }
  logger.info(`Shop header: ${set} categories given nav settings.`)
}
