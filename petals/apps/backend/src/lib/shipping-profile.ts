import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * Medusa only offers delivery for products linked to a shipping profile, and
 * products created without one (Seller Centre, imports) have none. Links the
 * products that lack one to the default profile (#40). Returns the links
 * made, so a workflow can undo them.
 */
export async function linkDefaultShippingProfile(container: MedusaContainer, productIds: string[]) {
  if (!productIds.length) return []
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data: profiles }, { data: products }] = await Promise.all([
    query.graph({ entity: "shipping_profile", fields: ["id"], filters: { type: "default" } }),
    query.graph({ entity: "product", fields: ["id", "shipping_profile.id"], filters: { id: productIds } }),
  ])
  const profileId = profiles[0]?.id
  if (!profileId) return []
  const links = (products as { id: string; shipping_profile?: { id: string } | null }[])
    .filter((p) => !p.shipping_profile)
    .map((p) => ({ [Modules.PRODUCT]: { product_id: p.id }, [Modules.FULFILLMENT]: { shipping_profile_id: profileId } }))
  if (links.length) await container.resolve(ContainerRegistrationKeys.LINK).create(links)
  return links
}
