import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { HelpEntryInputType } from "../../../../lib/help"
import { HELP_MODULE } from "../../../../modules/help"
import type HelpModuleService from "../../../../modules/help/service"

/** GET /admin/v1/help: every tip and FAQ, published or not (#112). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const help: HelpModuleService = req.scope.resolve(HELP_MODULE)
  const entries = await help.listHelpEntries({}, { order: { kind: "DESC", rank: "ASC", created_at: "ASC" }, take: 1000 })
  res.json({ help_entries: entries })
}

/** POST /admin/v1/help: add a tip or FAQ. A tip's key is unique per audience and language. */
export async function POST(req: AuthenticatedMedusaRequest<HelpEntryInputType>, res: MedusaResponse) {
  const help: HelpModuleService = req.scope.resolve(HELP_MODULE)
  const b = req.validatedBody
  if (b.kind === "tip") {
    const [dup] = await help.listHelpEntries({ kind: "tip", key: b.key!, audience: b.audience, locale: b.locale }, { take: 1 })
    if (dup) throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, `There is already a "${b.key}" tip in this language.`)
  }
  const entry = await help.createHelpEntries({ ...b, key: b.kind === "tip" ? b.key! : null, pages: b.kind === "faq" ? b.pages! : null } as never)
  res.status(201).json({ help_entry: entry })
}
