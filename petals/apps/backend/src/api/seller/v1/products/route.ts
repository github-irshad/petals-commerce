import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import SellerProductLink from "../../../../links/seller-product"
import { getSellerContext } from "../../../../lib/seller-context"
import type { SellerListQueryType } from "../validators"

export const SELLER_PRODUCT_FIELDS = [
  "product.id",
  "product.title",
  "product.handle",
  "product.status",
  "product.thumbnail",
  "product.created_at",
  "product.updated_at",
  // Approval status (board #104); the reason shows when it was sent back
  "product.listing.status",
  "product.listing.sent_back_reason",
  "product.listing.submitted_at",
  "product.listing.reviewed_at",
]

/** GET /seller/v1/products: only the signed-in seller's products, paginated. */
export async function GET(
  req: AuthenticatedMedusaRequest<unknown, SellerListQueryType>,
  res: MedusaResponse
) {
  const { sellerId } = await getSellerContext(req)
  const { limit, offset } = req.validatedQuery as SellerListQueryType
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data, metadata } = await query.graph({
    entity: SellerProductLink.entryPoint,
    fields: SELLER_PRODUCT_FIELDS,
    filters: { seller_id: sellerId },
    pagination: { skip: offset, take: limit },
  })
  res.json({
    products: data.map((row: { product: unknown }) => row.product),
    count: metadata?.count ?? data.length,
    limit,
    offset,
  })
}
