import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { setSellerProductPhotosWorkflow } from "../../../../../../workflows/seller-product"

/**
 * POST /seller/v1/products/:id/images: add up to 8 photos (multipart field
 * "files"). Each is checked by its bytes, re-encoded to WebP and renamed
 * (#30). A live product goes back to review.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const files = ((req as unknown as { files?: { buffer: Buffer; originalname: string }[] }).files ?? [])
  if (!files.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose at least one photo.")
  const { result } = await setSellerProductPhotosWorkflow(req.scope).run({
    input: {
      seller_id: sellerId,
      seller_user_id: sellerUserId,
      product_id: req.params.id,
      add: files.map((f) => ({ filename: "photo", content_base64: f.buffer.toString("base64") })),
    },
  })
  res.status(201).json(result)
}
