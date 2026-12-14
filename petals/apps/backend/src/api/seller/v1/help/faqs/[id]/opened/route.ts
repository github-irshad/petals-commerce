import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { HELP_MODULE } from "../../../../../../../modules/help"
import type HelpModuleService from "../../../../../../../modules/help/service"
import { getSellerContext } from "../../../../../../../lib/seller-context"

/** POST /seller/v1/help/faqs/:id/opened: counts that a seller opened this FAQ (#112). */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await getSellerContext(req, { allowOnboarding: true })
  const ok = /^help_[A-Z0-9]{10,40}$/.test(req.params.id) && (await (req.scope.resolve(HELP_MODULE) as HelpModuleService).countOpened(req.params.id))
  res.status(ok ? 204 : 404).send()
}
