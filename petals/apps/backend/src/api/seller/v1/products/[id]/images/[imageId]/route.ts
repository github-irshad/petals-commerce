import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { getSellerContext } from "../../../../../../../lib/seller-context"
import { setSellerProductPhotosWorkflow } from "../../../../../../../workflows/seller-product"

/**
 * DELETE /seller/v1/products/:id/images/:imageId: remove a photo, and its
 * file from the bucket so the old URL stops working. A live product goes
 * back to review.
 */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["images.id", "images.url"],
    filters: { id: req.params.id },
  })
  const url: string | undefined = data[0]?.images?.find((i: { id: string }) => i.id === req.params.imageId)?.url
  const { result } = await req.scope.resolve(Modules.LOCKING).execute(
    `product-photos:${req.params.id}`,
    () =>
      setSellerProductPhotosWorkflow(req.scope).run({
        input: { seller_id: sellerId, seller_user_id: sellerUserId, product_id: req.params.id, remove_image_id: req.params.imageId },
      }),
    { timeout: 30 }
  )
  // Best effort: the product no longer shows it either way.
  const key = url?.slice(url.indexOf("products/"))
  if (key?.startsWith("products/")) {
    await req.scope.resolve(Modules.FILE).deleteFiles([decodeURIComponent(key)]).catch(() => undefined)
  }
  res.json({ removed: req.params.imageId, back_to_review: result.back_to_review })
}
