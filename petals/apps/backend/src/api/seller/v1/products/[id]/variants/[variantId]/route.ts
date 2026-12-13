import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../../../lib/seller-context"
import { ensureSellerStockLocation } from "../../../../../../../lib/seller-stock-location"
import { updateSellerVariantWorkflow } from "../../../../../../../workflows/seller-product"
import type { SellerUpdateVariantType } from "../../../../validators"

/**
 * POST /seller/v1/products/:id/variants/:variantId: price, SKU or stock (#28).
 * A price move over 30% on a live product sends it back to review.
 */
export async function POST(req: AuthenticatedMedusaRequest<SellerUpdateVariantType>, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  await updateSellerVariantWorkflow(req.scope).run({
    input: {
      seller_id: sellerId,
      product_id: req.params.id,
      variant_id: req.params.variantId,
      location_id: await ensureSellerStockLocation(req.scope, sellerId),
      ...req.validatedBody,
    },
  })
  res.json({ variant: { id: req.params.variantId } })
}
