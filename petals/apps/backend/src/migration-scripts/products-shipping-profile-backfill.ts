import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { linkDefaultShippingProfile } from "../lib/shipping-profile"

/**
 * Board #40: products made before new products got a shipping profile
 * (Seller Centre, imports) are linked to the default one, so the cart can
 * offer them delivery. Safe to run more than once.
 */
export default async function productsShippingProfileBackfill({ container }: { container: MedusaContainer }) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  let linked = 0
  for (let skip = 0; ; skip += 200) {
    const { data } = await query.graph({ entity: "product", fields: ["id"], pagination: { skip, take: 200, order: { created_at: "ASC" } } })
    if (!data.length) break
    linked += (await linkDefaultShippingProfile(container, data.map((p) => p.id))).length
  }
  if (linked) container.resolve(ContainerRegistrationKeys.LOGGER).info(`Linked ${linked} products to the default shipping profile.`)
}
