import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAttributeSetForProduct, getProductAttributeValues } from "../../../../../../lib/attributes"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { assertSellerOwnsProduct } from "../../../../../../workflows/seller-product"
import { setSellerProductAttributesWorkflow } from "../../../../../../workflows/seller-product-attributes"
import type { AdminSetProductAttributesType } from "../../../../../admin/v1/products/validators"

async function load(req: AuthenticatedMedusaRequest) {
  const set = await getAttributeSetForProduct(req.scope, req.params.id)
  return { attribute_set: set, attributes: await getProductAttributeValues(req.scope, req.params.id, set) }
}

/** GET /seller/v1/products/:id/attributes: the category's fields and this product's values (#109). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  await assertSellerOwnsProduct(req.scope, sellerId, req.params.id)
  res.json(await load(req))
}

/** POST /seller/v1/products/:id/attributes: replace the values, checked against the category's set. */
export async function POST(req: AuthenticatedMedusaRequest<AdminSetProductAttributesType>, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const { result } = await setSellerProductAttributesWorkflow(req.scope).run({
    input: { seller_id: sellerId, seller_user_id: sellerUserId, product_id: req.params.id, values: req.validatedBody.values },
  })
  res.json({ ...(await load(req)), back_to_review: result.back_to_review })
}
