import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { noteChange } from "../../../../../lib/audit/change"
import { updateBrandConfigWorkflow } from "../../../../../workflows/update-brand-config"
import type { AdminUpdateBrandConfigType } from "../validators"

async function load(req: AuthenticatedMedusaRequest, id: string) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "brand_config",
    fields: ["*", "sales_channel.id", "sales_channel.name"],
    filters: { id },
  })
  if (!data[0]) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Brand settings not found.")
  }
  return data[0]
}

/** GET /admin/v1/brand-configs/:id */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json({ brand_config: await load(req, req.params.id) })
}

/** POST /admin/v1/brand-configs/:id: update whitelisted fields only. */
export async function POST(
  req: AuthenticatedMedusaRequest<AdminUpdateBrandConfigType>,
  res: MedusaResponse
) {
  const before = await load(req, req.params.id)
  await updateBrandConfigWorkflow(req.scope).run({
    input: { id: req.params.id, update: req.validatedBody },
  })
  const brand_config = await load(req, req.params.id)
  const sent = (from: object) => Object.fromEntries(Object.entries(from).filter(([k]) => k in req.validatedBody))
  noteChange(req, sent(before), sent(brand_config))
  res.json({ brand_config })
}
