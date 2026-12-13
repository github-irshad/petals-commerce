import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import SellerProductLink from "../../../../links/seller-product"
import { getSellerContext } from "../../../../lib/seller-context"
import type { SellerCreateProductType, SellerListQueryType } from "../validators"
import { brandSalesChannelIds, ensureSellerStockLocation } from "../../../../lib/seller-stock-location"
import { createSellerProductWorkflow } from "../../../../workflows/seller-product"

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
  // The maker's brand (#204)
  "product.product_brand.name",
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

/**
 * POST /seller/v1/products: create a draft product with its variants, prices
 * and stock at the seller's own location (#28). Goes live only after review.
 */
export async function POST(req: AuthenticatedMedusaRequest<SellerCreateProductType>, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  const locationId = await ensureSellerStockLocation(req.scope, sellerId)
  const { result } = await createSellerProductWorkflow(req.scope).run({
    input: {
      seller_id: sellerId,
      location_id: locationId,
      sales_channel_ids: await brandSalesChannelIds(req.scope),
      product: req.validatedBody,
    },
  })
  res.status(201).json({ product: { id: result.id, status: "draft" } })
}
