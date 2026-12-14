import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { HELP_MODULE } from "../../../../../modules/help"
import type HelpModuleService from "../../../../../modules/help/service"

/** GET /admin/v1/help/insights: most-opened FAQs and searches that found nothing (#112). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const help: HelpModuleService = req.scope.resolve(HELP_MODULE)
  const [opened, misses] = await Promise.all([
    help.listHelpEntries({ kind: "faq" }, { select: ["id", "title", "opened_count", "audience"], order: { opened_count: "DESC" }, take: 20 }),
    help.listHelpSearchMisses({}, { select: ["query", "count", "last_at", "audience"], order: { count: "DESC", last_at: "DESC" }, take: 50 }),
  ])
  res.json({ most_opened: opened.filter((o) => o.opened_count > 0), failed_searches: misses })
}
