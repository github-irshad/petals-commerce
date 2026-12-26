import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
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
