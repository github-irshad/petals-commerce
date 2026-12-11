import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import SellerProductLink from "../../../../../links/seller-product"
import { getSellerContext } from "../../../../../lib/seller-context"
import { SELLER_PRODUCT_FIELDS } from "../route"

/**
 * GET /seller/v1/products/:id. Another seller's product is a 404, never a
 * 403, so ids can't be probed.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: SellerProductLink.entryPoint,
    fields: SELLER_PRODUCT_FIELDS,
    filters: { seller_id: sellerId, product_id: req.params.id },
  })
  if (!data[0]) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  }
  res.json({ product: data[0].product })
}
