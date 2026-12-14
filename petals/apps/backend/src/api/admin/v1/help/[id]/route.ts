import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import type { HelpEntryUpdateType } from "../../../../../lib/help"
import { HELP_MODULE } from "../../../../../modules/help"
import type HelpModuleService from "../../../../../modules/help/service"

async function load(req: AuthenticatedMedusaRequest) {
  const help: HelpModuleService = req.scope.resolve(HELP_MODULE)
  const [entry] = await help.listHelpEntries({ id: req.params.id }, { take: 1 })
  if (!entry) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Help text not found.")
  return { help, entry }
}

/** POST /admin/v1/help/:id: edit a tip or FAQ; live on the next page load (#112). */
export async function POST(req: AuthenticatedMedusaRequest<HelpEntryUpdateType>, res: MedusaResponse) {
  const { help, entry } = await load(req)
  if (entry.kind === "tip" && req.validatedBody.pages !== undefined) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Tips aren't tied to pages.")
  if (entry.kind === "faq" && req.validatedBody.pages !== undefined && !req.validatedBody.pages?.length)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose at least one page for this question.")
  const updated = await help.updateHelpEntries({ id: entry.id, ...req.validatedBody } as never)
  res.json({ help_entry: updated })
}

/** DELETE /admin/v1/help/:id */
export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { help, entry } = await load(req)
  await help.softDeleteHelpEntries([entry.id])
  res.json({ id: entry.id, deleted: true })
}
