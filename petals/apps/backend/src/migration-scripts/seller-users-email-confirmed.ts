import type { ExecArgs } from "@medusajs/framework/types"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"

/**
 * Board #201 makes a confirmed email a must for Seller Centre. Users of
 * sellers that were already trading (created or approved by an admin before
 * this check existed) are marked confirmed, so they aren't locked out.
 * Draft sign-ups are left alone: they confirm by code.
 */
export default async function sellerUsersEmailConfirmed({ container }: ExecArgs) {
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const users = await sellers.listSellerUsers(
    { email_verified_at: null, status: "active" },
    { relations: ["seller"], select: ["id", "seller.status"] }
  )
  const trading = users.filter((u) => ["approved", "restricted", "paused"].includes(u.seller?.status ?? ""))
  if (trading.length) {
    const now = new Date()
    await sellers.updateSellerUsers(trading.map((u) => ({ id: u.id, email_verified_at: now })))
  }
}
