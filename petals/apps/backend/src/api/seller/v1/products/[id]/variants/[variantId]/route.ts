import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { feePreview } from "../../../../../../../lib/fee-preview"
import { priceChangedTooMuch, type PriceSnapshot } from "../../../../../../../lib/listing"
import { packageOf } from "../../../../../../../lib/package-size"
import { getSellerContext } from "../../../../../../../lib/seller-context"
import { ensureSellerStockLocation } from "../../../../../../../lib/seller-stock-location"
import { assertSellerOwnsProduct, updateSellerVariantWorkflow } from "../../../../../../../workflows/seller-product"
import type { SellerUpdateVariantType } from "../../../../validators"

/**
 * POST /seller/v1/products/:id/variants/:variantId: price, SKU, stock or
 * package weight and size (#28, #207, edited in place from the products table, #108). A price move over 30% on
 * a live product sends it back to review (listing-guard); `back_to_review`
 * says so straight away so the table can show it.
 */
export async function POST(req: AuthenticatedMedusaRequest<SellerUpdateVariantType>, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  const body = req.validatedBody
  await assertSellerOwnsProduct(req.scope, sellerId, req.params.id)
  // Read before saving: the guard may move the listing as soon as the price changes.
  let backToReview = false
  if (body.price !== undefined) {
    const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "product",
      fields: ["listing.status", "listing.approved_price_snapshot"],
      filters: { id: req.params.id },
    })
    const listing = (data[0] as { listing?: { status: string; approved_price_snapshot: PriceSnapshot | null } | null })?.listing
    backToReview =
      listing?.status === "live" && priceChangedTooMuch(listing.approved_price_snapshot, { [req.params.variantId]: { inr: body.price } })
  }
  await updateSellerVariantWorkflow(req.scope).run({
    input: {
      seller_id: sellerId,
      product_id: req.params.id,
      variant_id: req.params.variantId,
      location_id: await ensureSellerStockLocation(req.scope, sellerId),
      ...body,
    },
  })
  res.json({
    variant: {
      id: req.params.variantId,
      ...(body.price !== undefined ? { price: body.price, ...feePreview(body.price) } : {}),
      ...(body.quantity !== undefined ? { stock: body.quantity } : {}),
      ...packageOf(body),
    },
    back_to_review: backToReview,
  })
}
