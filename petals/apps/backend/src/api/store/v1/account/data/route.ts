import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { exportShopperData } from "../../../../../lib/shopper-account"

/** GET /store/v1/account/data: download my data (#39), as a JSON file. Own account only. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const data = await exportShopperData(req.scope, req.auth_context.actor_id)
  res.setHeader("Content-Disposition", `attachment; filename="selected-by-mike-my-data-${data.exported_at.slice(0, 10)}.json"`)
  res.setHeader("Cache-Control", "no-store")
  res.json(data)
}
