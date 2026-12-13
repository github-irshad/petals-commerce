import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getSellerContext } from "../../../../../../lib/seller-context"
import { declarationProblems, loadDeclarationState } from "../../../../../../lib/declaration"
import type { SaveDeclarationType } from "../../../../../../lib/declaration-validator"
import { assertSellerOwnsProduct } from "../../../../../../workflows/seller-product"
import { saveProductDeclarationWorkflow } from "../../../../../../workflows/product-declaration"

/** GET /seller/v1/products/:id/declaration: the legal details and what's missing (#29). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req)
  await assertSellerOwnsProduct(req.scope, sellerId, req.params.id)
  const { declaration, variants } = await loadDeclarationState(req.scope, req.params.id)
  res.json({ declaration, variants, missing: declarationProblems(declaration, variants) })
}

/** POST /seller/v1/products/:id/declaration: save legal details. A live product goes back to review. */
export async function POST(req: AuthenticatedMedusaRequest<SaveDeclarationType>, res: MedusaResponse) {
  const { sellerId, sellerUserId } = await getSellerContext(req)
  const { result } = await saveProductDeclarationWorkflow(req.scope).run({
    input: { product_id: req.params.id, seller_id: sellerId, actor: sellerUserId, actor_type: "seller", declaration: req.validatedBody },
  })
  const { declaration, variants } = await loadDeclarationState(req.scope, req.params.id)
  res.json({ declaration, variants, missing: declarationProblems(declaration, variants), back_to_review: result.back_to_review })
}
