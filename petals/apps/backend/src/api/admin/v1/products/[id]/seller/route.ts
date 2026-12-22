import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { setProductSellerWorkflow } from "../../../../../../workflows/set-product-seller"
import type { AdminSetProductSellerType } from "../../../sellers/validators"

async function sellerOf(req: AuthenticatedMedusaRequest) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "seller.id", "seller.display_name", "seller.handle", "seller.status", "seller.cod_allowed"],
    filters: { id: req.params.id },
  })
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  return data[0].seller ?? null
}

/** GET /admin/v1/products/:id/seller: who sells this product. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ seller: await sellerOf(req) })
}

/** POST /admin/v1/products/:id/seller: move the product to another seller (#192). */
export async function POST(req: AuthenticatedMedusaRequest<AdminSetProductSellerType>, res: MedusaResponse) {
  await setProductSellerWorkflow(req.scope).run({ input: { product_id: req.params.id, seller_id: req.validatedBody.seller_id } })
  res.json({ seller: await sellerOf(req) })
}
