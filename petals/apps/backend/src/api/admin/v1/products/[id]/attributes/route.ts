import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getAttributeSetForProduct, getProductAttributeValues } from "../../../../../../lib/attributes"
import { setProductAttributesWorkflow } from "../../../../../../workflows/set-product-attributes"
import type { AdminSetProductAttributesType } from "../../validators"

async function respond(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const set = await getAttributeSetForProduct(req.scope, req.params.id)
  res.json({
    attribute_set: set,
    attributes: await getProductAttributeValues(req.scope, req.params.id, set),
  })
}

/** GET /admin/v1/products/:id/attributes: the product's set and values. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await respond(req, res)
}

/** POST /admin/v1/products/:id/attributes: replace values, validated against the set. */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminSetProductAttributesType>,
  res: MedusaResponse
) {
  await setProductAttributesWorkflow(req.scope).run({
    input: { product_id: req.params.id, values: req.validatedBody.values },
  })
  await respond(req, res)
}
