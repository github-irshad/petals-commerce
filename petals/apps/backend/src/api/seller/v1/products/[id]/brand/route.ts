import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../../lib/seller-context"
import type { SetProductBrandType } from "../../../../../../lib/product-brand"
import { loadProductBrand } from "../../../../../../lib/product-brand-http"
import { setProductBrandWorkflow } from "../../../../../../workflows/product-brand"

/** POST /seller/v1/products/:id/brand: set ({ name }) or clear ({ name: null }) the brand (#204). */
export async function POST(req: AuthenticatedMedusaRequest<SetProductBrandType>, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const { result } = await setProductBrandWorkflow(req.scope).run({
    input: { product_id: req.params.id, name: req.validatedBody.name, seller_id: sellerId, actor: sellerUserId, actor_type: "seller" },
  })
  res.json({ brand: await loadProductBrand(req.scope, req.params.id), back_to_review: result.back_to_review })
}
