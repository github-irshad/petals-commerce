import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { sellerReturnPhotoKey } from "../../../../../../../lib/order-care/seller-returns"
import { getPrivateStorage } from "../../../../../../../lib/private-storage"
import { getSellerContext } from "../../../../../../../lib/seller-context"
import { decryptFile } from "../../../../../../../lib/sensitive-data"

/** GET /seller/v1/returns/:id/photos/:photoId: one photo on the seller's own return (#127; WebP, never cached). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  const key = await sellerReturnPhotoKey(req.scope, sellerId, req.params.id, req.params.photoId)
  const file = decryptFile(await getPrivateStorage().get(key), key)
  res.setHeader("content-type", "image/webp")
  res.setHeader("cache-control", "private, no-store")
  res.setHeader("x-content-type-options", "nosniff")
  res.setHeader("content-security-policy", "default-src 'none'; sandbox")
  res.send(file)
}
