import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"

/** Auth actor type for Seller Centre users. Their actor id is a seller_user id. */
export const SELLER_ACTOR = "seller_user"

export type SellerContext = {
  sellerId: string
  sellerUserId: string
  role: "owner" | "staff"
  sellerStatus: string
}

/** Seller statuses that can use the catalogue, stock and order routes. */
const TRADING_STATUSES = new Set(["approved", "restricted", "paused"])

/**
 * Resolves the signed-in seller user's seller. Every /seller/v1 route calls
 * this and filters by `sellerId`, so a seller only ever sees its own data.
 *
 * - Only `active` users pass (not `invited` or `disabled`).
 * - Suspended sellers are always refused.
 * - Catalogue, stock and order routes also need an approved seller
 *   (`approved`, `restricted` or `paused`); onboarding routes such as /me
 *   pass `{ allowOnboarding: true }` so a seller can finish sign-up.
 */
export async function getSellerContext(
  req: AuthenticatedMedusaRequest,
  { allowOnboarding = false }: { allowOnboarding?: boolean } = {}
): Promise<SellerContext> {
  const actorId = req.auth_context?.actor_id
  if (!actorId || req.auth_context.actor_type !== SELLER_ACTOR) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Sign in to Seller Centre.")
  }
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const [user] = await sellers.listSellerUsers(
    { id: actorId },
    { relations: ["seller"], select: ["id", "role", "status", "seller.id", "seller.status"] }
  )
  if (!user || user.status !== "active" || !user.seller || user.seller.status === "suspended") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "This account can't open Seller Centre.")
  }
  if (!allowOnboarding && !TRADING_STATUSES.has(user.seller.status)) {
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      "Your seller account isn't approved yet. Finish onboarding first."
    )
  }
  return {
    sellerId: user.seller.id,
    sellerUserId: user.id,
    role: user.role,
    sellerStatus: user.seller.status,
  }
}
