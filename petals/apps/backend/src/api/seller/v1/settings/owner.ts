import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { getSellerContext } from "../../../../lib/seller-context"

/** The signed-in seller, who must be the account owner (settings that matter for money and tax). */
export async function ownerContext(req: AuthenticatedMedusaRequest) {
  const context = await getSellerContext(req)
  if (context.role !== "owner") throw new MedusaError(MedusaError.Types.FORBIDDEN, "Only the account owner can change this.")
  return context
}
