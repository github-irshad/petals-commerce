import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { repeatMatches } from "../../../../lib/seller-repeat"
import { SELLER_MODULE } from "../../../../modules/seller"
import type SellerModuleService from "../../../../modules/seller/service"
import type { AdminVerificationQueueQueryType } from "../sellers/validators"

/**
 * GET /admin/v1/seller-verification: applications waiting for review
 * (oldest submitted first). Defaults to submitted, in review and needs
 * changes. repeat_account lists suspended sellers and rejected
 * applicants the application shares details with (#130).
 */
export async function GET(req: AuthenticatedMedusaRequest<unknown, AdminVerificationQueueQueryType>, res: MedusaResponse) {
  const { status, limit, offset } = req.validatedQuery as AdminVerificationQueueQueryType
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const [rows, count] = await sellers.listAndCountSellers(
    { status: status ? [status] : ["submitted", "in_review", "needs_changes"] },
    {
      select: ["id", "handle", "display_name", "legal_name", "city", "state", "status", "submitted_at", "review_note", "created_at"],
      skip: offset,
      take: limit,
      order: { submitted_at: "ASC", created_at: "ASC" },
    }
  )
  const repeats = await repeatMatches(req.scope, rows.map((s) => s.id))
  res.setHeader("Cache-Control", "no-store")
  res.json({ sellers: rows.map((s) => ({ ...s, repeat_account: repeats.get(s.id) ?? [] })), count, limit, offset })
}
