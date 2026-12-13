import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { AddBatchType } from "../../../../../../../../lib/batch-validators"
import { productBatches } from "../../../../../../../../lib/batch-view"
import { getSellerContext } from "../../../../../../../../lib/seller-context"
import { ensureSellerStockLocation } from "../../../../../../../../lib/seller-stock-location"
import { addStockBatchWorkflow } from "../../../../../../../../workflows/stock-batch"

/** POST /seller/v1/products/:id/variants/:variantId/batches: add a batch; stock follows (#110). */
export async function POST(req: AuthenticatedMedusaRequest<AddBatchType>, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  await addStockBatchWorkflow(req.scope).run({
    input: {
      seller_id: sellerId,
      product_id: req.params.id,
      variant_id: req.params.variantId,
      location_id: await ensureSellerStockLocation(req.scope, sellerId),
      ...req.validatedBody,
    },
  })
  res.status(201).json(await productBatches(req.scope, req.params.id))
}
