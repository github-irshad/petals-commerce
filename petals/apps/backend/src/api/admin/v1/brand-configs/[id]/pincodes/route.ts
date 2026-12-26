import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { pincodeReport } from "../../../../../../lib/shipping/pincode-rules"

/** GET /admin/v1/brand-configs/:id/pincodes: where this brand's parcels come back from, and couriers that refuse the door (#117). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "brand_config", fields: ["id", "sales_channel.id"], filters: { id: req.params.id } })
  const channel = (data[0] as { sales_channel?: { id: string } | null } | undefined)?.sales_channel?.id
  if (!channel) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Brand settings not found.")
  res.json(await pincodeReport(req.scope, channel, req.validatedQuery as { limit: number; offset: number }))
}
