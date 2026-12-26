import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { feePreviewer } from "../../../../../lib/fees"
import { getSellerContext } from "../../../../../lib/seller-context"
import type { SellerFeePreviewType } from "../../validators"

/**
 * POST /seller/v1/fees/preview: "You get" for prices in a category, before
 * the product exists (#120). The same calculation as the products table and
 * the order. Reads only; a POST so a long list of prices fits.
 */
export async function POST(req: AuthenticatedMedusaRequest<SellerFeePreviewType>, res: MedusaResponse) {
  await getSellerContext(req)
  const { category_id, prices } = req.validatedBody
  const youGet = await feePreviewer(req.scope)
  res.json({ previews: prices.map((price) => ({ price, ...youGet(price, [category_id]) })) })
}
