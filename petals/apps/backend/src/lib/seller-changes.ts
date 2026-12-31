import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { zGstin } from "./indian-ids"
import { publicSellerDetails } from "./seller-public"
import { decrypt } from "./sensitive-data"

/*
 * Changes an approved seller asks for in Settings that our team checks first
 * (#131, lifecycles §13): bank account, business details, closing the
 * account. The reads here are shared by Seller Centre and the admin.
 */

export const CHANGE_KINDS = ["bank", "business", "close"] as const
export type ChangeKind = (typeof CHANGE_KINDS)[number]
export type ChangeStatus = "pending" | "approved" | "rejected" | "cancelled"

/** No payout for this long after a bank account change is asked for. */
export const PAYOUT_HOLD_MS = 24 * 60 * 60_000

export type BankDetails = { bank_account_id: string; account_holder: string; account_last4: string; ifsc: string }
export type BusinessDetails = { legal_name: string; display_name: string; city: string; state: string; gstin_last4: string; gstin_encrypted?: string; gstin_hash?: string }
export type CloseDetails = { reason: string | null }

export type ChangeRow = {
  id: string
  seller_id: string
  kind: ChangeKind
  status: ChangeStatus
  details: unknown
  requested_by: string
  decided_by: string | null
  decided_at: Date | null
  decision_note: string | null
  created_at: Date
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

const text = (max: number) => z.string().trim().min(1).max(max).regex(/^[^<>]*$/, "Use plain text.")
const password = z.string().min(1, "Enter your password.").max(200)

export const SellerBusinessChange = z
  .object({
    legal_name: text(200),
    display_name: text(120),
    city: text(80),
    // Left out: the GSTIN (and its state) stays as it is.
    gstin: zGstin.optional(),
  })
  .strict()
export type SellerBusinessChangeType = z.infer<typeof SellerBusinessChange>

export const SellerCloseAccount = z.object({ reason: z.string().trim().max(500).optional(), current_password: password }).strict()
export type SellerCloseAccountType = z.infer<typeof SellerCloseAccount>

export const SellerChangePassword = z.object({ current_password: password, new_password: password }).strict()
export type SellerChangePasswordType = z.infer<typeof SellerChangePassword>

export const AdminSellerChangesQuery = z
  .object({
    status: z.enum(["pending", "approved", "rejected", "cancelled"]).default("pending"),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
export type AdminSellerChangesQueryType = z.infer<typeof AdminSellerChangesQuery>

export const AdminSellerChangeDecision = z
  .object({ action: z.enum(["approve", "reject"]), note: z.string().trim().min(1).max(1000).optional() })
  .strict()
  .refine((b) => b.action !== "reject" || !!b.note, { message: "Tell the seller why.", path: ["note"] })
export type AdminSellerChangeDecisionType = z.infer<typeof AdminSellerChangeDecision>

/** A :id path param that isn't a change id is a 404. */
export function parseChangeId(id: string): string {
  if (!/^schg_[0-9A-Za-z]{1,40}$/.test(id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Request not found.")
  return id
}

// ---------------------------------------------------------------------------
// The signed-in person's password
// ---------------------------------------------------------------------------

/** The signed-in login's email, from its auth identity (never from the request body). */
export async function sellerLoginEmail(req: AuthenticatedMedusaRequest): Promise<string> {
  const identity = await req.scope.resolve(Modules.AUTH).retrieveAuthIdentity(req.auth_context.auth_identity_id, { relations: ["provider_identities"] })
  const email = identity.provider_identities?.find((p) => p.provider === "emailpass")?.entity_id
  if (!email) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This login has no password. Contact seller support.")
  return email
}

/**
 * Asks for the password again before moving money, closing the account or
 * changing the password, so a browser left signed in isn't enough. Tries
 * are rate limited per login (middlewares).
 */
export async function confirmSellerPassword(req: AuthenticatedMedusaRequest, current: string): Promise<string> {
  const email = await sellerLoginEmail(req)
  const { success } = await req.scope.resolve(Modules.AUTH).authenticate("emailpass", { url: "", headers: {}, query: {}, protocol: "https", body: { email, password: current } })
  if (!success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "That password isn't right.")
  return email
}

// ---------------------------------------------------------------------------
// What stops an account from closing
// ---------------------------------------------------------------------------

export type ClosingBlocker = { kind: "orders" | "return_windows" | "returns" | "refunds"; count: number; text: string }

const OPEN_WORK = `
  with mine as (
    select o.id, o.status, o.canceled_at, s.package_status, t.return_window_days,
      coalesce(s.delivered_at, (
        select max(f.delivered_at) from order_fulfillment ofl
        join fulfillment f on f.id = ofl.fulfillment_id and f.deleted_at is null and f.canceled_at is null
        where ofl.order_id = o.id and ofl.deleted_at is null
      )) as delivered_at
    from payment_allocation pa
    join "order" o on o.id = pa.order_id and o.deleted_at is null
    left join order_terms t on t.order_id = o.id and t.deleted_at is null
    left join package_shipment s on s.order_id = o.id and s.deleted_at is null
    where pa.seller_id = ? and pa.deleted_at is null
  ), live as (
    select * from mine
    where status <> 'canceled' and canceled_at is null
      and coalesce(package_status, '') not in ('cancelled', 'rto_delivered', 'lost_or_damaged')
  )
  select
    (select count(*)::int from live where delivered_at is null) as orders,
    (select count(*)::int from live where delivered_at + make_interval(days => coalesce(return_window_days, 0)::int) > ?) as return_windows,
    (select count(*)::int from package_return where seller_id = ? and deleted_at is null and status not in ('rejected', 'refunded', 'cancelled', 'closed')) as returns,
    (select count(*)::int from package_refund r join mine m on m.id = r.order_id where r.deleted_at is null and r.status <> 'refunded') as refunds`

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * Open work that keeps the account from closing. A return a claim was raised
 * for counts as open. Payouts have no ledger yet (#121), so our team
 * confirms they are settled before approving.
 */
export async function closingBlockers(container: MedusaContainer, sellerId: string, now = new Date()): Promise<ClosingBlocker[]> {
  const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { rows } = await knex.raw(OPEN_WORK, [sellerId, now, sellerId])
  const n = rows[0] as Record<ClosingBlocker["kind"], number>
  const all: ClosingBlocker[] = [
    { kind: "orders", count: n.orders, text: `${plural(n.orders, "order")} not delivered yet` },
    { kind: "return_windows", count: n.return_windows, text: `${plural(n.return_windows, "delivered order")} still inside the return window` },
    { kind: "returns", count: n.returns, text: `${plural(n.returns, "open return or claim", "open returns or claims")}` },
    { kind: "refunds", count: n.refunds, text: `${plural(n.refunds, "refund")} not finished` },
  ]
  return all.filter((b) => b.count > 0)
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

/** A request without anything sensitive: last 4 only. */
export function changeView(c: ChangeRow) {
  const { gstin_encrypted: _e, gstin_hash: _h, bank_account_id: _b, ...details } = (c.details ?? {}) as Record<string, unknown>
  return { id: c.id, kind: c.kind, status: c.status, details, requested_at: iso(c.created_at)!, decided_at: iso(c.decided_at), decision_note: c.decision_note }
}

/** GET /seller/v1/settings/account: everything in Settings that isn't dispatch or notifications. */
export async function sellerAccountSettings(container: MedusaContainer, me: { sellerId: string; sellerUserId: string; role: string }, now = new Date()) {
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const [s, changes, blockers] = await Promise.all([
    sellers.retrieveSeller(me.sellerId, { relations: ["users", "addresses", "bank_accounts"] }),
    sellers.listSellerChanges({ seller_id: me.sellerId }, { order: { created_at: "DESC", id: "DESC" }, take: 20 }) as unknown as Promise<ChangeRow[]>,
    closingBlockers(container, me.sellerId, now),
  ])
  const user = (s.users ?? []).find((u) => u?.id === me.sellerUserId)
  const bank = (s.bank_accounts ?? []).find((b) => b?.is_active)
  const pickup = (s.addresses ?? []).find((a) => a?.type === "pickup")
  // The latest request of each kind: waiting, or how the last one ended.
  const latest = CHANGE_KINDS.map((k) => changes.find((c) => c.kind === k)).filter((c): c is ChangeRow => !!c)
  const pendingBank = latest.some((c) => c.kind === "bank" && c.status === "pending")
  const until = s.payouts_held_until && new Date(s.payouts_held_until) > now ? iso(s.payouts_held_until) : null
  return {
    can_edit: me.role === "owner",
    business: { legal_name: s.legal_name, display_name: s.display_name, business_type: s.business_type, gstin_last4: s.gstin_last4, pan_last4: s.pan_last4, city: s.city, state: s.state },
    // Exactly what shoppers see (#281)
    public_details: { name: s.display_name, ...publicSellerDetails(s) },
    pickup_address: pickup
      ? { contact_name: pickup.contact_name, phone: pickup.phone, address_1: pickup.address_1, address_2: pickup.address_2, landmark: pickup.landmark, city: pickup.city, state: pickup.state, pincode: pickup.pincode }
      : null,
    bank: bank ? { account_holder: bank.account_holder, account_last4: bank.account_last4, ifsc: bank.ifsc } : null,
    payouts: { on_hold: pendingBank || !!until, held_until: until },
    changes: latest.map(changeView),
    closing_blockers: blockers.map(({ kind, count, text: t }) => ({ kind, count, text: t })),
    login: { name: user?.name ?? null, email: user?.email ?? null, phone: user?.phone ?? null, role: me.role },
  }
}

/** Admin list, oldest waiting first; decided ones newest first. */
export async function listSellerChanges(container: MedusaContainer, { status, limit, offset }: AdminSellerChangesQueryType) {
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const [rows, count] = (await sellers.listAndCountSellerChanges({ status }, { take: limit, skip: offset, order: status === "pending" ? { created_at: "ASC", id: "ASC" } : { decided_at: "DESC", id: "DESC" } })) as unknown as [ChangeRow[], number]
  const named = rows.length ? await sellers.listSellers({ id: Array.from(new Set(rows.map((r) => r.seller_id))) }, { select: ["id", "display_name", "status"] }) : []
  const byId = new Map(named.map((s) => [s.id, { id: s.id, display_name: s.display_name, status: s.status }]))
  return { changes: rows.map((r) => ({ ...changeView(r), seller: byId.get(r.seller_id) ?? null })), count, limit, offset }
}

/** Admin detail: the asked-for values in full, next to the ones in force. Never cached. */
export async function sellerChangeDetail(container: MedusaContainer, id: string) {
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const [row] = (await sellers.listSellerChanges({ id: parseChangeId(id) }, { take: 1 })) as unknown as ChangeRow[]
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Request not found.")
  const s = await sellers.retrieveSeller(row.seller_id, { relations: ["users", "bank_accounts"] })
  const owner = (s.users ?? []).find((u) => u?.role === "owner")
  const reveal = (v?: string | null) => (v ? decrypt(v) : null)
  const accountOf = (b: { account_holder: string; account_number_encrypted: string; ifsc: string } | null | undefined) =>
    b ? { account_holder: b.account_holder, account_number: reveal(b.account_number_encrypted), ifsc: b.ifsc } : null
  let current: Record<string, unknown> | null = null
  let asked: Record<string, unknown> | null = null
  if (row.kind === "bank") {
    current = accountOf((s.bank_accounts ?? []).find((b) => b?.is_active))
    asked = accountOf((s.bank_accounts ?? []).find((b) => b?.id === (row.details as BankDetails).bank_account_id))
  }
  if (row.kind === "business") {
    const d = row.details as BusinessDetails
    current = { legal_name: s.legal_name, display_name: s.display_name, city: s.city, state: s.state, gstin: reveal(s.gstin_encrypted) }
    asked = { legal_name: d.legal_name, display_name: d.display_name, city: d.city, state: d.state, gstin: reveal(d.gstin_encrypted ?? s.gstin_encrypted) }
  }
  return {
    ...changeView(row),
    seller: { id: s.id, display_name: s.display_name, status: s.status },
    owner: owner ? { name: owner.name, email: owner.email, phone: owner.phone } : null,
    current,
    asked,
    payouts_held_until: iso(s.payouts_held_until),
    closing_blockers: row.kind === "close" && row.status === "pending" ? await closingBlockers(container, s.id) : [],
  }
}
