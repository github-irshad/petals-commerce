import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { UpdateBatchType } from "../../../../../../../lib/batch-validators"
import { productBatches } from "../../../../../../../lib/batch-view"
import { getSellerContext } from "../../../../../../../lib/seller-context"
import { ensureSellerStockLocation } from "../../../../../../../lib/seller-stock-location"
import { updateStockBatchWorkflow } from "../../../../../../../workflows/stock-batch"

/** POST /seller/v1/products/:id/batches/:batchId: correct a quantity or recall the batch (#110). */
export async function POST(req: AuthenticatedMedusaRequest<UpdateBatchType>, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  await updateStockBatchWorkflow(req.scope).run({
    input: {
      seller_id: sellerId,
      product_id: req.params.id,
      batch_id: req.params.batchId,
      location_id: await ensureSellerStockLocation(req.scope, sellerId),
      ...req.validatedBody,
    },
  })
  res.json(await productBatches(req.scope, req.params.id))
}
