import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { groupNumber } from "../order-group/number"
import { SELLER_MODULE } from "../../modules/seller"
import type SellerModuleService from "../../modules/seller/service"

/** GET /admin/v1/audit-events query (#49). */
export const AuditEventsQuery = z
  .object({
    kind: z.enum(["admin_action", "price", "refund"]).optional(),
    // The exact id of what was changed (product variant, seller, refund…) or of who did it.
    id: z.string().trim().regex(/^[A-Za-z0-9_-]{1,100}$/).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict()
export type AuditEventsQueryType = z.infer<typeof AuditEventsQuery>

/** Filters for the list; the dates are whole days in India. */
export function auditFilters({ kind, id, from, to }: AuditEventsQueryType): Record<string, unknown> {
  const when = {
    ...(from ? { $gte: new Date(`${from}T00:00:00+05:30`) } : {}),
    ...(to ? { $lt: new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 86_400_000) } : {}),
  }
  return { ...(kind ? { kind } : {}), ...(id ? { $or: [{ entity_id: id }, { actor_id: id }] } : {}), ...(from || to ? { occurred_at: when } : {}) }
}

type Row = { actor_type: string; actor_id?: string | null }

/** Who the ids are: the team member's email, the seller's shop name. Shoppers stay an id. */
export async function actorNames(container: MedusaContainer, rows: Row[]): Promise<Map<string, string>> {
  const ids = (type: string, prefix: string) => Array.from(new Set(rows.filter((r) => r.actor_type === type && r.actor_id?.startsWith(prefix)).map((r) => r.actor_id as string)))
  const users = ids("admin", "user_")
  const people = ids("seller", "selu_")
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const [admins, sellerUsers] = await Promise.all([
    users.length ? container.resolve(Modules.USER).listUsers({ id: users }, { select: ["id", "email"], take: users.length, withDeleted: true }) : [],
    people.length ? sellers.listSellerUsers({ id: people }, { select: ["id"], relations: ["seller"], take: people.length, withDeleted: true }) : [],
  ])
  return new Map<string, string>([...admins.map((u) => [u.id, u.email] as [string, string]), ...sellerUsers.map((u) => [u.id, (u as unknown as { seller?: { display_name?: string } }).seller?.display_name ?? "Seller"] as [string, string])])
}

/** What each kind of id is called where our team can read it. Names come from today's data, also for an item deleted since. */
const NAMED: { prefix: string; entity: string; fields: string[]; name: (row: Record<string, any>) => string | null | undefined }[] = [
  { prefix: "pcat_", entity: "product_category", fields: ["id", "name", "parent_category.name"], name: (r) => (r.parent_category ? `${r.parent_category.name}: ${r.name}` : r.name) },
  { prefix: "prod_", entity: "product", fields: ["id", "title"], name: (r) => r.title },
  { prefix: "variant_", entity: "product_variant", fields: ["id", "title", "product.title"], name: (r) => [r.product?.title, r.title].filter(Boolean).join(", ") },
  { prefix: "sel_", entity: "seller", fields: ["id", "display_name"], name: (r) => r.display_name },
  { prefix: "bcfg_", entity: "brand_config", fields: ["id", "name"], name: (r) => r.name },
  { prefix: "order_", entity: "order", fields: ["id", "order_group.display_id"], name: (r) => (r.order_group?.display_id ? groupNumber(r.order_group.display_id) : null) },
]

/** What the ids in the list are, by name: a category, product, seller or order number. Anything else stays an id. */
export async function itemNames(container: MedusaContainer, rows: { entity_id?: string | null }[]): Promise<Map<string, string>> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const all = Array.from(new Set(rows.map((r) => r.entity_id).filter((id): id is string => !!id)))
  const found = await Promise.all(
    NAMED.map(async ({ prefix, entity, fields, name }) => {
      const ids = all.filter((id) => id.startsWith(prefix))
      if (!ids.length) return []
      const { data } = await query.graph({ entity, fields, filters: { id: ids }, withDeleted: true } as never)
      return (data as Record<string, any>[]).map((r) => [r.id, name(r)] as const)
    })
  )
  return new Map(found.flat().filter((f): f is [string, string] => !!f[1]))
}
