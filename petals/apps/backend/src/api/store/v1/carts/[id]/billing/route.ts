import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

/**
 * GET /store/v1/carts/:id/billing (#175): the GSTIN saved on the bag's
 * billing address, so checkout can show it again. Medusa's store cart
 * routes never return address metadata. Signed-in shoppers only, for their
 * own open bag in the key's sales channels; the GSTIN is a business's tax
 * id, so a guest bag never shows it.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const channelIds = (req as unknown as { publishable_key_context?: { sales_channel_ids?: string[] } }).publishable_key_context?.sales_channel_ids ?? []
  const me = req.auth_context?.actor_type === "customer" ? req.auth_context.actor_id : null
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id", "customer_id", "sales_channel_id", "completed_at", "billing_address.metadata"],
    filters: { id: req.params.id },
  })
  const cart = data[0] as
    | { customer_id?: string | null; sales_channel_id?: string | null; completed_at?: unknown; billing_address?: { metadata?: Record<string, unknown> | null } | null }
    | undefined
  if (!me || !cart || cart.completed_at || !cart.sales_channel_id || !channelIds.includes(cart.sales_channel_id) || cart.customer_id !== me) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Bag not found.")
  }
  const gstin = cart.billing_address?.metadata?.gstin
  res.json({ billing: { gstin: typeof gstin === "string" ? gstin : null } })
}
