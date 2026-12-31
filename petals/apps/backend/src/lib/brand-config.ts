import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/** Fields that are safe to show shoppers. Internal settings stay server-side. */
export const PUBLIC_BRAND_CONFIG_FIELDS = [
  "id",
  "handle",
  "name",
  "domain",
  "legal_name",
  "head_office_address",
  "branch_addresses",
  "theme_key",
  "return_window_days",
  "cod_enabled",
  "announcement",
  "homepage",
  "support_email",
  "support_phone",
  "support_whatsapp",
  "grievance_officer",
] as const

export type BrandConfigRecord = {
  id: string
  handle: string
  name: string
  domain: string | null
  legal_name?: string | null
  head_office_address?: string | null
  branch_addresses?: string[] | null
  theme_key: string
  return_window_days: number
  return_rules: Record<string, unknown> | null
  shipping_rules: Record<string, unknown> | null
  dispatch_rules?: Record<string, unknown> | null
  cod_enabled: boolean
  cod_rules?: Record<string, unknown> | null
  max_shopper_sessions?: number
  announcement: string | null
  support_email: string | null
  support_phone: string | null
  support_whatsapp?: string | null
  grievance_officer: Record<string, unknown> | null
  notification_templates: Record<string, unknown> | null
  homepage: Record<string, string> | null
}

/**
 * The brand config for the first of these sales channels that has one.
 * This is how services read brand behaviour: from the request's sales
 * channel (publishable key, cart or order), never from a hard-coded brand.
 */
export async function getBrandConfigForSalesChannels(
  container: MedusaContainer,
  salesChannelIds: string[],
  fields: readonly string[] = ["*"]
): Promise<BrandConfigRecord | null> {
  if (!salesChannelIds.length) {
    return null
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "sales_channel",
    fields: ["id", ...fields.map((f) => `brand_config.${f}`)],
    filters: { id: salesChannelIds },
  })
  // `brand_config` comes from the link; generated types appear only after a build.
  const rows = data as unknown as { id: string; brand_config?: BrandConfigRecord | null }[]
  const byId = new Map(rows.map((sc) => [sc.id, sc.brand_config]))
  for (const id of salesChannelIds) {
    const config = byId.get(id)
    if (config) {
      return config
    }
  }
  return null
}
