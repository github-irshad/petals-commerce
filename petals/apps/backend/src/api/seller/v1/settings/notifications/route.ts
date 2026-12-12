import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { getSellerContext } from "../../../../../lib/seller-context"
import { SELLER_MODULE } from "../../../../../modules/seller"
import type SellerModuleService from "../../../../../modules/seller/service"
import { sellerChannels } from "../../../../../workflows/notify-seller"
import type { SellerNotificationSettingsType } from "../../validators"

/** GET /seller/v1/settings/notifications: where the seller gets updates. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { sellerId } = await getSellerContext(req, { allowOnboarding: true, allowUnverifiedEmail: true })
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const seller = await sellers.retrieveSeller(sellerId, { select: ["notification_channels"] })
  res.json({ notifications: { channels: sellerChannels(seller.notification_channels), available: ["email", "whatsapp", "sms"] } })
}

/** POST /seller/v1/settings/notifications: choose channels (owner only). */
export async function POST(req: AuthenticatedMedusaRequest<SellerNotificationSettingsType>, res: MedusaResponse) {
  const { sellerId, role } = await getSellerContext(req, { allowOnboarding: true })
  if (role !== "owner") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Only the account owner can change notification settings.")
  }
  const channels = [...new Set(req.validatedBody.channels)]
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  await sellers.updateSellers({ id: sellerId, notification_channels: { channels } })
  res.json({ notifications: { channels, available: ["email", "whatsapp", "sms"] } })
}
