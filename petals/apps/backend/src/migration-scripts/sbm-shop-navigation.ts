import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { CATEGORIES } from "../lib/catalogue"

/**
 * The first order of the main categories in the shop's menus (board #142, EC-334),
 * in `nav_rank` of their metadata. sbm-top-order then copies it to Medusa's own
 * order, which the menus and the admin use (EC-349).
 */
const ORDER = CATEGORIES.filter((c) => !c.parent).map((c) => c.handle)

export default async function sbmShopNavigation({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const products = container.resolve(Modules.PRODUCT)
  const found = await products.listProductCategories({ handle: ORDER }, { select: ["id", "handle", "metadata"] })
  let set = 0
  for (const c of found) {
    const meta = (c.metadata ?? {}) as Record<string, unknown>
    if (meta.nav_rank !== undefined) continue
    await products.updateProductCategories(c.id, { metadata: { ...meta, nav_rank: ORDER.indexOf(c.handle) + 1 } })
    set++
  }
  logger.info(`Shop header: ${set} main categories put in order.`)
}
