import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { productBatches } from "../../../../../../lib/batch-view"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { assertSellerOwnsProduct } from "../../../../../../workflows/seller-product"

/** GET /seller/v1/products/:id/batches: each variant's batches, first to ship first (#110). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  await assertSellerOwnsProduct(req.scope, sellerId, req.params.id)
  res.json(await productBatches(req.scope, req.params.id))
}
