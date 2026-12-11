import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"

/** Auth actor type for Seller Centre users. Their actor id is a seller_user id. */
export const SELLER_ACTOR = "seller_user"

export type SellerContext = { sellerId: string; sellerUserId: string; role: "owner" | "staff" }

/**
 * Resolves the signed-in seller user's seller. Every /seller/v1 route calls
 * this and filters by `sellerId`, so a seller only ever sees its own data.
 * Disabled users and suspended sellers are refused.
 */
export async function getSellerContext(req: AuthenticatedMedusaRequest): Promise<SellerContext> {
  const actorId = req.auth_context?.actor_id
  if (!actorId || req.auth_context.actor_type !== SELLER_ACTOR) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Sign in to Seller Centre.")
  }
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const [user] = await sellers.listSellerUsers(
    { id: actorId },
    { relations: ["seller"], select: ["id", "role", "status", "seller.id", "seller.status"] }
  )
  if (!user || user.status === "disabled" || !user.seller || user.seller.status === "suspended") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "This account can't open Seller Centre.")
  }
  return { sellerId: user.seller.id, sellerUserId: user.id, role: user.role }
}
