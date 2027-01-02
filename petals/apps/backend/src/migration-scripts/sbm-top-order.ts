import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * The menus now follow the order of Medusa's own Categories page (EC-349).
 * Before, main categories had their own order in `nav_rank`; this copies it
 * over once, so that nothing moves in the shop. `nav_rank` is no longer read.
 */
export default async function sbmTopOrder({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const products = container.resolve(Modules.PRODUCT)
  const main = await products.listProductCategories({ parent_category_id: null }, { select: ["id", "name", "rank", "metadata"] })
  const old = (c: (typeof main)[number]) => (typeof c.metadata?.nav_rank === "number" ? c.metadata.nav_rank : Infinity)
  main.sort((a, b) => (old(a) === old(b) ? 0 : old(a) - old(b)) || (a.rank ?? 0) - (b.rank ?? 0) || a.name.localeCompare(b.name))
  // One after the other: Medusa moves the ones behind it each time.
  for (const [rank, c] of main.entries()) await products.updateProductCategories(c.id, { rank })
  logger.info(`Shop menu: ${main.length} main categories keep their order on the Categories page.`)
}
