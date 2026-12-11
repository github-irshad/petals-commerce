import type { MedusaContainer } from "@medusajs/framework/types"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"

/**
 * The seller that owns local demo products (starter seed and
 * seed-demo-products). Every product needs a seller (board #96).
 * Never used for real catalogue data.
 */
export async function ensureDemoSeller(container: MedusaContainer): Promise<string> {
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
