import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ORDER_GROUP_MODULE } from "../modules/order-group"
import type OrderGroupModuleService from "../modules/order-group/service"

/*
 * Bag retention (#80, DPDP data minimisation: keep personal data only as
 * long as it is needed). A bag holds an email, addresses and a phone
 * number, so abandoned ones are deleted, with their addresses:
 * - a guest's bag (no customer, or a customer without an account) after
 *   `guest_days` without activity;
 * - a signed-in shopper's bag after `account_days` without activity
 *   (their bag follows them across devices, #79, so it is kept longer).
 * Activity is the latest change to the bag or any of its lines.
 *
 * Never deleted (kept and counted):
 * - a completed bag, or one an order or order group was placed from;
 * - a bag with any payment recorded: if money was taken without an order,
 *   the provider-side check (#208) must still find it, so we never guess;
 * - an authorized payment session (money held), or a pending /
 *   requires-more session changed within `payment_quiet_days` (longer than
 *   the payment checks' 3-day look-back, #42 and #208).
 *
 * Each bag is re-checked under the same lock cart completion takes (the
 * cart id), so a bag that comes back to life between the check and the
 * delete is kept. Pages walk a (updated_at, id) cursor, so kept bags never
 * block the ones after them; at most `max_deletions` a run (an error is
 * logged when a run reaches it, so the backlog gets attention). Safe to run
 * again. Logs counts only, never ids, emails or addresses.
 */
export const CART_RETENTION = {
  guest_days: 30,
  account_days: 90,
  payment_quiet_days: 7,
  page_size: 200,
  // Deletions per run, and pages read per run (bounds the run when most bags are kept)
  max_deletions: 2000,
  max_pages: 50,
  // Addresses left behind by bags deleted before #80 cleaned them up, per run
  orphan_addresses_per_run: 500,
  lock_timeout_seconds: 5,
}

type Row = Record<string, any>
type Rules = typeof CART_RETENTION

/**
 * Deletes bags with their address rows. Addresses go FIRST: the bag's
 * references are ON DELETE SET NULL, so if deleting the bags then fails, a
 * retry still finds the bags; the other way round, the address ids would be
 * lost with the bags and the addresses kept forever. Used by retention and
 * by account erasure (#80).
 */
export async function deleteCartsWithAddresses(
  carts: { deleteCarts(ids: string[]): Promise<unknown>; deleteAddresses(ids: string[]): Promise<unknown> },
  cartIds: string[],
  addressIds: string[]
) {
  const addresses = [...new Set(addressIds.filter(Boolean))]
  if (addresses.length) await carts.deleteAddresses(addresses)
  if (cartIds.length) await carts.deleteCarts(cartIds)
  return addresses.length
}
const DAY = 86_400_000
const ms = (v: unknown) => (v ? new Date(v as string).getTime() : 0)

export type RetentionResult = {
  checked: number
  deleted: number
  addresses_deleted: number
  orphan_addresses_deleted: number
  kept_order: number
  kept_payment: number
  kept_paid: number
  kept_recent: number
  kept_locked: number
  hit_cap: boolean
}

type Verdict = "delete" | "kept_order" | "kept_payment" | "kept_paid" | "kept_recent"

/** Whether one bag can go now. Reads everything it needs, so it can be repeated under the lock. */
async function verdictFor(container: MedusaContainer, cartId: string, now: number, rules: Rules): Promise<{ verdict: Verdict; addresses: string[] }> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [{ data: carts }, { data: orderLinks }, { data: payLinks }, grouped] = await Promise.all([
    query.graph({ entity: "cart", fields: ["id", "customer_id", "completed_at", "updated_at", "shipping_address_id", "billing_address_id", "items.updated_at"], filters: { id: cartId } }),
    query.graph({ entity: "order_cart", fields: ["cart_id"], filters: { cart_id: cartId } }),
    query.graph({ entity: "cart_payment_collection", fields: ["payment_collection_id"], filters: { cart_id: cartId } }),
    groups.listOrderGroups({ cart_id: cartId }, { select: ["id"], withDeleted: true, take: 1 }),
  ])
  const c = carts[0] as Row | undefined
  if (!c) return { verdict: "kept_recent", addresses: [] }
  const addresses = [c.shipping_address_id, c.billing_address_id].filter((a): a is string => !!a)
  if (c.completed_at || orderLinks.length || grouped.length) return { verdict: "kept_order", addresses }

  const pcIds = (payLinks as Row[]).map((l) => l.payment_collection_id as string)
  if (pcIds.length) {
    const { data: pcs } = await query.graph({ entity: "payment_collection", fields: ["id", "payments.id", "payment_sessions.status", "payment_sessions.updated_at"], filters: { id: pcIds } })
    const sessions = (pcs as Row[]).flatMap((pc) => ((pc.payment_sessions ?? []) as (Row | null)[]).filter((s): s is Row => !!s))
    if ((pcs as Row[]).some((pc) => ((pc.payments ?? []) as unknown[]).some(Boolean))) return { verdict: "kept_paid", addresses }
    const quietBefore = now - rules.payment_quiet_days * DAY
    if (sessions.some((s) => s.status === "authorized" || (["pending", "requires_more"].includes(s.status) && ms(s.updated_at) >= quietBefore))) return { verdict: "kept_payment", addresses }
  }

  let account = false
  if (c.customer_id) {
    const [cust] = await container.resolve(Modules.CUSTOMER).listCustomers({ id: c.customer_id }, { select: ["id", "has_account"], take: 1 })
    account = cust?.has_account === true
  }
  const last = Math.max(ms(c.updated_at), ...((c.items ?? []) as (Row | null)[]).map((i) => ms(i?.updated_at)))
  const before = now - (account ? rules.account_days : rules.guest_days) * DAY
  return { verdict: last < before ? "delete" : "kept_recent", addresses }
}

/** Deletes cart addresses no bag points to any more (left by deletions before #80), a bounded number a run. */
async function deleteOrphanAddresses(container: MedusaContainer, olderThan: Date, limit: number) {
  // The limit applies to orphans themselves (an anti-join), so addresses still in use never use it up.
  // Query builder, parameterised; any bag row (even a soft-deleted one) counts as using the address.
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION) as any
  const rows = (await knex("cart_address as a")
    .select("a.id")
    .whereNull("a.deleted_at")
    .andWhere("a.created_at", "<", olderThan)
    .whereNotExists(function (this: any) {
      this.select(knex.raw("1")).from("cart as c").where(function (this: any) {
        this.whereRaw("c.shipping_address_id = a.id").orWhereRaw("c.billing_address_id = a.id")
      })
    })
    .orderBy([{ column: "a.created_at" }, { column: "a.id" }])
    .limit(limit)) as { id: string }[]
  if (!rows.length) return 0
  await container.resolve(Modules.CART).deleteAddresses(rows.map((r) => r.id))
  return rows.length
}

export async function deleteAbandonedCarts(container: MedusaContainer, { now = new Date(), rules = CART_RETENTION }: { now?: Date; rules?: Rules } = {}): Promise<RetentionResult> {
  const carts = container.resolve(Modules.CART)
  const locking = container.resolve(Modules.LOCKING)
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  const t = now.getTime()
  const guestBefore = new Date(t - rules.guest_days * DAY)
  const r: RetentionResult = { checked: 0, deleted: 0, addresses_deleted: 0, orphan_addresses_deleted: 0, kept_order: 0, kept_payment: 0, kept_paid: 0, kept_recent: 0, kept_locked: 0, hit_cap: false }
  let cursor: { updated_at: Date; id: string } | null = null

  for (let page = 0; page < rules.max_pages && r.deleted < rules.max_deletions; page++) {
    // Oldest first, after the cursor. Only bags untouched since the guest cut-off can qualify at all.
    const after = cursor ? { $or: [{ updated_at: { $gt: cursor.updated_at } }, { updated_at: cursor.updated_at, id: { $gt: cursor.id } }] } : {}
    const rows = (await carts.listCarts({ completed_at: null, updated_at: { $lt: guestBefore }, ...after } as never, { select: ["id", "updated_at"], order: { updated_at: "ASC", id: "ASC" }, take: rules.page_size } as never)) as unknown as Row[]
    if (!rows.length) break
    const last = rows[rows.length - 1]
    cursor = { updated_at: new Date(last.updated_at), id: last.id }

    for (const row of rows) {
      if (r.deleted >= rules.max_deletions) break
      r.checked++
      const first = await verdictFor(container, row.id, t, rules)
      if (first.verdict !== "delete") {
        r[first.verdict]++
        continue
      }
      // Re-check and delete under the cart's own lock (the key cart completion uses).
      let outcome: Verdict | "locked" = "locked"
      try {
        outcome = await locking.execute(
          row.id,
          async () => {
            const again = await verdictFor(container, row.id, Date.now(), rules)
            if (again.verdict !== "delete") return again.verdict
            r.addresses_deleted += await deleteCartsWithAddresses(carts, [row.id], again.addresses)
            await link.delete({ [Modules.CART]: { cart_id: row.id } })
            return "delete" as const
          },
          { timeout: rules.lock_timeout_seconds }
        )
      } catch {
        outcome = "locked"
      }
      if (outcome === "delete") r.deleted++
      else if (outcome === "locked") r.kept_locked++
      else r[outcome]++
    }
    if (rows.length < rules.page_size) break
  }
  r.hit_cap = r.deleted >= rules.max_deletions
  r.orphan_addresses_deleted = await deleteOrphanAddresses(container, guestBefore, rules.orphan_addresses_per_run)
  return r
}
