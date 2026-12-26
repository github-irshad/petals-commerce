import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { AUDIT_LOG_MODULE } from "../../modules/audit-log"
import type AuditLogModuleService from "../../modules/audit-log/service"
import { seenPrice, type SeenPrice } from "./prices"

type Raw = Parameters<typeof seenPrice>[0] & { price_set_id: string; updated_at?: string | Date }
const PRICE_FIELDS = ["id", "price_set_id", "amount", "currency_code", "min_quantity", "max_quantity", "price_list_id", "updated_at", "price_rules.attribute", "price_rules.operator", "price_rules.value"]

export async function pricesOf(container: MedusaContainer, filters: Record<string, unknown>): Promise<Raw[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "price", fields: PRICE_FIELDS, filters })
  return data as unknown as Raw[]
}

/** Which price set each price id belongs to (a deleted price is found through the copy the audit trail keeps), and every price in those sets now. */
export async function priceSnapshot(container: MedusaContainer, priceIds: string[]): Promise<{ setOf: Map<string, string>; prices: Map<string, SeenPrice[]> }> {
  const audit: AuditLogModuleService = container.resolve(AUDIT_LOG_MODULE)
  const [live, seen] = await Promise.all([pricesOf(container, { id: priceIds }), audit.listAuditPrices({ price_id: priceIds }, { select: ["price_id", "price_set_id"], take: null as never })])
  const setOf = new Map<string, string>([...seen.map((p) => [p.price_id, p.price_set_id] as [string, string]), ...live.map((p) => [p.id, p.price_set_id] as [string, string])])
  const prices = new Map<string, SeenPrice[]>()
  const sets = Array.from(new Set(Array.from(setOf.values())))
  for (const p of sets.length ? await pricesOf(container, { price_set_id: sets }) : []) prices.set(p.price_set_id, [...(prices.get(p.price_set_id) ?? []), seenPrice(p)])
  return { setOf, prices }
}
