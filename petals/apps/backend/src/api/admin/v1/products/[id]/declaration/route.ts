import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { declarationProblems, loadDeclarationState } from "../../../../../../lib/declaration"
import type { SaveDeclarationType } from "../../../../../../lib/declaration-validator"
import { saveProductDeclarationWorkflow } from "../../../../../../workflows/product-declaration"

/** GET /admin/v1/products/:id/declaration: legal details and what's missing (#29). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const state = await loadDeclarationState(req.scope, req.params.id)
  if (!state.variants.length && !state.declaration) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  }
  res.json({ declaration: state.declaration, variants: state.variants, missing: declarationProblems(state.declaration, state.variants) })
}

/** POST /admin/v1/products/:id/declaration: save legal details. */
export async function POST(req: AuthenticatedMedusaRequest<SaveDeclarationType>, res: MedusaResponse) {
  await saveProductDeclarationWorkflow(req.scope).run({
    input: { product_id: req.params.id, actor: req.auth_context.actor_id, actor_type: "admin", declaration: req.validatedBody },
  })
  const { declaration, variants } = await loadDeclarationState(req.scope, req.params.id)
  res.json({ declaration, variants, missing: declarationProblems(declaration, variants) })
}
