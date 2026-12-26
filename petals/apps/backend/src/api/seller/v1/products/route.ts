import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { assertCanAddProducts } from "../../../../lib/seller-health/access"
import { getSellerContext } from "../../../../lib/seller-context"
import type { SellerCreateProductType } from "../validators"
import { listSellerProducts, type SellerProductsQueryType } from "../../../../lib/seller-product-list"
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

/**
 * GET /seller/v1/products: the signed-in seller's products for the Seller
 * Centre table (#108): status tab, name or SKU search, paginated, with each
 * variant's price, MRP, stock and "You get", and counts per tab.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  res.json(await listSellerProducts(req.scope, sellerId, req.validatedQuery as SellerProductsQueryType))
}

/**
 * POST /seller/v1/products: create a draft product with its variants, prices
 * and stock at the seller's own location (#28). Goes live only after review.
 */
export async function POST(req: AuthenticatedMedusaRequest<SellerCreateProductType>, res: MedusaResponse) {
  const { sellerId, sellerStatus } = await getSellerContext(req)
  assertCanAddProducts(sellerStatus)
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
