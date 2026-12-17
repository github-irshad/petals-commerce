import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { deleteShopperAccount } from "../../../../../lib/shopper-account"

/**
 * POST /store/v1/account/delete { code } (#39): erase the signed-in shopper's
 * account at once. Refused while orders are in progress; orders keep invoice
 * data only. The storefront then signs the shopper out.
 */
export async function POST(req: AuthenticatedMedusaRequest<{ code: string }>, res: MedusaResponse) {
  await deleteShopperAccount(req.scope, req.auth_context.actor_id, req.validatedBody.code)
  res.json({ deleted: true })
}
