import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { noteChange } from "../../../../../../lib/audit/change"
import { CURATION_DEFAULTS, type SaveCurationType } from "../../../../../../lib/curation"
import { saveProductCurationWorkflow } from "../../../../../../workflows/product-curation"

async function load(req: AuthenticatedMedusaRequest) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product", fields: ["id", "product_curation.*"], filters: { id: req.params.id } })
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  const c = (data[0].product_curation ?? {}) as Record<string, unknown>
  const curation = Object.fromEntries(
    Object.entries(CURATION_DEFAULTS).map(([k, d]) => [k, c[k] ?? d])
  ) as typeof CURATION_DEFAULTS
  const ids = curation.pairs_with_product_ids
  const { data: pairs } = ids.length
    ? await query.graph({ entity: "product", fields: ["id", "title", "thumbnail", "status"], filters: { id: ids } })
    : { data: [] }
  return { curation, pairs_with: ids.map((id) => pairs.find((p) => p.id === id)).filter(Boolean) }
}

/** GET /admin/v1/products/:id/curation: Mike's curation for a product (#84). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await load(req))
}

/** POST /admin/v1/products/:id/curation: change any of the curation fields. */
export async function POST(req: AuthenticatedMedusaRequest<SaveCurationType>, res: MedusaResponse) {
  const before = await load(req)
  await saveProductCurationWorkflow(req.scope).run({ input: { product_id: req.params.id, curation: req.validatedBody } })
  const saved = await load(req)
  noteChange(req, before.curation, saved.curation)
  res.json(saved)
}
