import { MedusaError } from "@medusajs/framework/utils"

/** Restricted and paused sellers can't add products (lifecycles §14). */
export function assertCanAddProducts(status: string) {
  if (status === "restricted" || status === "paused") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You can't add new products right now. Performance in Seller Centre says why and how to fix it.")
  }
}
