import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { removeFromWishlist } from "../../../../../lib/wishlist"

/** DELETE /store/v1/wishlist/:product_id (#86): remove a saved product. Removing one that isn't saved is fine. */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const id = String(req.params.product_id ?? "")
  if (!/^prod_[A-Za-z0-9]{1,60}$/.test(id)) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Unknown product.")
  await removeFromWishlist(req.scope, req.auth_context.actor_id, id)
  res.json({ removed: true })
}
