import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { SELLER_PASSWORD_RULE, strongSellerPassword } from "../../../../auth-guards"
import { confirmSellerPassword, type SellerChangePasswordType } from "../../../../../lib/seller-changes"
import { getSellerContext } from "../../../../../lib/seller-context"

/** POST /seller/v1/settings/password: change your own password, owner or staff (#131). */
export async function POST(req: AuthenticatedMedusaRequest<SellerChangePasswordType>, res: MedusaResponse) {
  const me = await getSellerContext(req)
  const { current_password, new_password } = req.validatedBody
  const email = await confirmSellerPassword(req, current_password)
  if (!strongSellerPassword(new_password, email)) throw new MedusaError(MedusaError.Types.INVALID_DATA, SELLER_PASSWORD_RULE)
  if (new_password === current_password) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose a password you aren't using now.")
  const { success } = await req.scope.resolve(Modules.AUTH).updateProvider("emailpass", { entity_id: email, password: new_password })
  if (!success) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "We couldn't change your password. Please try again.")
  // Staff change only their own login, so the owner's inbox is told only about the owner's.
  if (me.role === "owner") {
    await req.scope.resolve(Modules.EVENT_BUS).emit({ name: "seller.account_notice", data: { seller_id: me.sellerId, what: "password", key: `${me.sellerUserId}:${Date.now()}` } })
  }
  res.json({ changed: true })
}
