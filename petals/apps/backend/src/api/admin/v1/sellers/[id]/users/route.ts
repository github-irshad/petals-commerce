import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { createSellerUserWorkflow } from "../../../../../../workflows/create-seller"
import { parseSellerId, type AdminCreateSellerUserType } from "../../validators"

/** POST /admin/v1/sellers/:id/users: invite a seller user (sign-in comes in Seller S1). */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminCreateSellerUserType>,
  res: MedusaResponse
) {
  const { result } = await createSellerUserWorkflow(req.scope).run({
    input: { ...req.validatedBody, seller_id: parseSellerId(req.params.id) },
  })
  res.status(201).json({ seller_user: result })
}
