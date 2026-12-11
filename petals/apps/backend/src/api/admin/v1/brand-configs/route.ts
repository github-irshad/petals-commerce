import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/** GET /admin/v1/brand-configs: every brand's settings with its sales channel. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data, metadata } = await query.graph({
    entity: "brand_config",
    fields: ["*", "sales_channel.id", "sales_channel.name"],
    pagination: { skip: 0, take: 50 },
  })
  res.json({ brand_configs: data, count: metadata?.count ?? data.length })
}
