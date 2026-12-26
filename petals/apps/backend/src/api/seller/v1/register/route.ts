import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { registerSellerWorkflow } from "../../../../workflows/seller-signup"
import { rememberSellerDevice } from "../../../../lib/seller-repeat"
import type { SellerRegisterType } from "../onboarding/validators"

/**
 * POST /seller/v1/register: turns a new seller login (created with
 * POST /auth/seller_user/emailpass/register) into a draft seller with an
 * owner user. The email comes from the login, never from the body.
 */
export async function POST(req: AuthenticatedMedusaRequest<SellerRegisterType>, res: MedusaResponse) {
  if (req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This login already has a seller account.")
  }
  const auth = req.scope.resolve(Modules.AUTH)
  const identity = await auth.retrieveAuthIdentity(req.auth_context.auth_identity_id, {
    relations: ["provider_identities"],
  })
  const email = identity.provider_identities?.find((p) => p.provider === "emailpass")?.entity_id
  if (!email) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Sign up with an email and password first.")
  }
  const { result } = await registerSellerWorkflow(req.scope).run({
    input: { ...req.validatedBody, email: email.toLowerCase(), auth_identity_id: identity.id },
  })
  await rememberSellerDevice(req, result.seller.id)
  res.status(201).json({
    seller: { id: result.seller.id, display_name: result.seller.display_name, status: result.seller.status },
    seller_user: { id: result.user.id, email: result.user.email, role: result.user.role },
  })
}
