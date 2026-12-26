import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"

/**
 * The seller that owns local demo products (seed-sbm-demo). Every product needs
 * a seller (board #96). Never used for real catalogue data, so it is refused in
 * production (EC-254).
 */
export async function ensureDemoSeller(container: MedusaContainer): Promise<string> {
  if (process.env.NODE_ENV === "production") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Demo data can't be added in production.")
  }
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const [existing] = await sellers.listSellers({ handle: "demo-seller" }, { select: ["id"] })
  if (existing) {
    return existing.id
  }
  const created = await sellers.createSellers({
    handle: "demo-seller",
    display_name: "Demo seller",
    status: "approved",
  })
  return created.id
}
