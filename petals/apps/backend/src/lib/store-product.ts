import type { MedusaStoreRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

/** Throws 404 unless the product is published in one of the key's sales channels. */
export async function assertStoreProductVisible(req: MedusaStoreRequest, productId: string) {
  const channelIds = req.publishable_key_context?.sales_channel_ids ?? []
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "sales_channels.id"],
    filters: { id: productId, status: "published" },
  })
  if (!data[0]?.sales_channels?.some((sc) => sc && channelIds.includes(sc.id))) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  }
}
