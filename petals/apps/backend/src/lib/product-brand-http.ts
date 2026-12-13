import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

/** The product's brand as { name, handle }, or null. */
export async function loadProductBrand(container: MedusaContainer, productId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "product_brand.name", "product_brand.handle"],
    filters: { id: productId },
  })
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  const b = (data[0] as { product_brand?: { name: string; handle: string } | null }).product_brand
  return b ? { name: b.name, handle: b.handle } : null
}
