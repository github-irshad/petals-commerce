import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { HELP_MODULE } from "../../../../../modules/help"
import type HelpModuleService from "../../../../../modules/help/service"

/**
 * GET /admin/v1/help/insights?audience=seller|shopper: the most-opened FAQs
 * and the searches that found nothing, for one audience (#112, #184).
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { audience } = req.validatedQuery as { audience: "seller" | "shopper" }
  const help: HelpModuleService = req.scope.resolve(HELP_MODULE)
  const [opened, misses] = await Promise.all([
    help.listHelpEntries({ kind: "faq", audience }, { select: ["id", "title", "opened_count", "audience"], order: { opened_count: "DESC" }, take: 20 }),
    help.listHelpSearchMisses({ audience }, { select: ["query", "count", "last_at", "audience"], order: { count: "DESC", last_at: "DESC" }, take: 50 }),
  ])
  res.json({ audience, most_opened: opened.filter((o) => o.opened_count > 0), failed_searches: misses })
}
