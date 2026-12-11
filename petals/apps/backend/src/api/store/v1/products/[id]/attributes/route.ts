import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { getAttributeSetForProduct, getProductAttributeValues } from "../../../../../../lib/attributes"

/**
 * GET /store/v1/products/:id/attributes: the product's attribute values for
 * the product page. Only published products in the key's sales channels.
 */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const channelIds = req.publishable_key_context?.sales_channel_ids ?? []
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "status", "sales_channels.id"],
    filters: { id: req.params.id, status: "published" },
  })
  const product = data[0]
  const visible = product?.sales_channels?.some((sc) => sc && channelIds.includes(sc.id))
  if (!product || !visible) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  }
  const set = await getAttributeSetForProduct(req.scope, product.id)
  res.json({ attributes: await getProductAttributeValues(req.scope, product.id, set) })
}
