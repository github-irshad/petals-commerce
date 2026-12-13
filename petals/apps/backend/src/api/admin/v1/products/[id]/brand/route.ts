import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { SetProductBrandType } from "../../../../../../lib/product-brand"
import { loadProductBrand } from "../../../../../../lib/product-brand-http"
import { setProductBrandWorkflow } from "../../../../../../workflows/product-brand"

/** GET /admin/v1/products/:id/brand: the product's brand (#204). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ brand: await loadProductBrand(req.scope, req.params.id) })
}

/** POST /admin/v1/products/:id/brand: set ({ name }) or clear ({ name: null }) the brand. */
export async function POST(req: AuthenticatedMedusaRequest<SetProductBrandType>, res: MedusaResponse) {
  await setProductBrandWorkflow(req.scope).run({
    input: { product_id: req.params.id, name: req.validatedBody.name, actor: req.auth_context.actor_id, actor_type: "admin" },
  })
  res.json({ brand: await loadProductBrand(req.scope, req.params.id) })
}
