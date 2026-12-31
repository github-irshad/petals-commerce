import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { emitEventStep } from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { panFromGstin, stateFromGstin } from "../lib/indian-ids"
import { closingBlockers, PAYOUT_HOLD_MS, type BankDetails, type BusinessDetails, type ChangeKind, type ChangeRow, type SellerBusinessChangeType } from "../lib/seller-changes"
import type { SellerPublicDetailsType } from "../lib/seller-public"
import { findSellerStockLocation } from "../lib/seller-stock-location"
import { encrypt, last4, lookupHash } from "../lib/sensitive-data"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { moveListingWorkflow } from "./product-listing"
import { uniqueOr, type AddressData, type BankStepData } from "./seller-signup"

/*
 * Settings changes by an approved seller (board #131, lifecycles §13). Bank,
 * business and closing wait for our team; the pickup address and the contact
 * shoppers see change at once.
 */

const CAN_CHANGE = ["approved", "restricted", "paused"]
const sellersOf = (container: { resolve: (k: string) => unknown }) => container.resolve(SELLER_MODULE) as SellerModuleService

/** One settings change or decision at a time for a seller. */
const locked = <T>(container: { resolve: (k: string) => any }, sellerId: string, work: () => Promise<T>): Promise<T> =>
  container.resolve(Modules.LOCKING).execute(`seller-change:${sellerId}`, work, { timeout: 15 })

// ---------------------------------------------------------------------------
// Ask for a change
// ---------------------------------------------------------------------------

export type RequestSellerChangeInput = { seller_id: string; seller_user_id: string } & (
  | { kind: "bank"; data: BankStepData }
  | { kind: "business"; data: SellerBusinessChangeType }
  | { kind: "close"; data: { reason?: string } }
)

type RequestUndo = { change_id: string; bank_account_id?: string; held?: { id: string; payouts_held_until: Date | null } }

async function businessDetails(sellers: SellerModuleService, sellerId: string, d: SellerBusinessChangeType): Promise<BusinessDetails> {
  const s = await sellers.retrieveSeller(sellerId)
  const details: BusinessDetails = { legal_name: d.legal_name, display_name: d.display_name, city: d.city, state: s.state ?? "", gstin_last4: s.gstin_last4 ?? "" }
  if (d.gstin && lookupHash(d.gstin) !== s.gstin_hash) {
    // A different PAN is a different legal person: its own account, agreement and tax records.
    if (s.pan_hash && lookupHash(panFromGstin(d.gstin)) !== s.pan_hash) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "This GSTIN belongs to a different PAN. A new business needs its own seller account; contact seller support.")
    }
    Object.assign(details, { gstin_encrypted: encrypt(d.gstin), gstin_hash: lookupHash(d.gstin), gstin_last4: last4(d.gstin), state: stateFromGstin(d.gstin) })
  }
  const same = !details.gstin_hash && d.legal_name === s.legal_name && d.display_name === s.display_name && d.city === s.city
  if (same) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Nothing has changed yet.")
  return details
}

const requestStep = createStep(
  "request-seller-change",
  async (input: RequestSellerChangeInput, { container }) =>
    locked(container, input.seller_id, async () => {
      const sellers = sellersOf(container)
      const seller = await sellers.retrieveSeller(input.seller_id, { relations: ["bank_accounts"] })
      if (!CAN_CHANGE.includes(seller.status)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Your seller account can't be changed right now. Contact seller support.")
      const waiting = await sellers.listSellerChanges({ seller_id: seller.id, status: "pending", kind: [input.kind, "close"] }, { select: ["id", "kind"] })
      if (waiting.length) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, waiting.some((w) => w.kind === input.kind) ? "We're still checking your last request. Cancel it first to send a new one." : "You asked to close your account. Cancel that first.")
      }
      const undo: Partial<RequestUndo> = {}
      let details: Record<string, unknown>
      try {
        if (input.kind === "bank") {
          const active = (seller.bank_accounts ?? []).find((b) => b?.is_active)
          if (active && active.account_number_hash === lookupHash(input.data.account_number) && active.ifsc === input.data.ifsc) {
            throw new MedusaError(MedusaError.Types.INVALID_DATA, "Payouts already go to this account.")
          }
          // Kept inactive until our team approves it.
          const account = await sellers.createSellerBankAccounts({
            seller_id: seller.id,
            account_holder: input.data.account_holder,
            account_number_encrypted: encrypt(input.data.account_number),
            account_number_hash: lookupHash(input.data.account_number),
            account_last4: last4(input.data.account_number),
            ifsc: input.data.ifsc,
            is_active: false,
          })
          undo.bank_account_id = account.id
          details = { bank_account_id: account.id, account_holder: account.account_holder, account_last4: account.account_last4, ifsc: account.ifsc } satisfies BankDetails
          undo.held = { id: seller.id, payouts_held_until: seller.payouts_held_until }
          await sellers.updateSellers({ id: seller.id, payouts_held_until: new Date(Date.now() + PAYOUT_HOLD_MS) })
        } else if (input.kind === "business") {
          details = await businessDetails(sellers, seller.id, input.data)
        } else {
          const open = await closingBlockers(container as MedusaContainer, seller.id)
          if (open.length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `You can't close the account yet: ${open.map((b) => b.text).join(", ")}.`)
          details = { reason: input.data.reason || null }
        }
        const change = await uniqueOr(
          () => sellers.createSellerChanges({ seller_id: seller.id, kind: input.kind, details, requested_by: input.seller_user_id }),
          "We're still checking your last request."
        )
        return new StepResponse({ change_id: change.id, last4: (details.account_last4 as string | undefined) ?? null }, { ...undo, change_id: change.id } as RequestUndo)
      } catch (e) {
        if (undo.held) await sellers.updateSellers(undo.held)
        if (undo.bank_account_id) await sellers.deleteSellerBankAccounts(undo.bank_account_id)
        throw e
      }
    }),
  async (undo: RequestUndo | undefined, { container }) => {
    if (!undo) return
    const sellers = sellersOf(container)
    await sellers.deleteSellerChanges(undo.change_id)
    if (undo.held) await sellers.updateSellers(undo.held)
    if (undo.bank_account_id) await sellers.deleteSellerBankAccounts(undo.bank_account_id)
  }
)

/** Takes every product on sale or in review off sale. Safe to run again: products already off are skipped. */
const takeProductsOffSaleStep = createStep(
  "take-seller-products-off-sale",
  async (input: { seller_id: string; actor: string; actor_type: "seller" | "admin"; run: boolean }, { container }) => {
    if (!input.run) return new StepResponse({ count: 0 })
    const knex = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const { rows } = await knex.raw(
      `select sp.product_id
       from seller_seller_product_product sp
       join product_product_product_approval_listing pl on pl.product_id = sp.product_id and pl.deleted_at is null
       join listing l on l.id = pl.listing_id and l.deleted_at is null and l.status in ('live', 'pending')
       where sp.seller_id = ? and sp.deleted_at is null`,
      [input.seller_id]
    )
    for (const { product_id } of rows as { product_id: string }[]) {
      await moveListingWorkflow(container).run({ input: { product_id, move: "deactivate", actor: input.actor, actor_type: input.actor_type, reason: "The seller is closing their account." } })
    }
    return new StepResponse({ count: rows.length })
  }
)

export const requestSellerChangeWorkflow = createWorkflow("request-seller-change", (input: RequestSellerChangeInput) => {
  const change = requestStep(input)
  takeProductsOffSaleStep(transform(input, (i) => ({ seller_id: i.seller_id, actor: i.seller_user_id, actor_type: "seller" as const, run: i.kind === "close" })))
  emitEventStep(
    transform({ input, change }, ({ input, change }) => ({
      eventName: "seller.change_requested",
      data: { seller_id: input.seller_id, change_id: change.change_id, kind: input.kind, last4: change.last4 },
    }))
  )
  return new WorkflowResponse(change)
})

// ---------------------------------------------------------------------------
// Decide (admin) or cancel (seller)
// ---------------------------------------------------------------------------

export type DecideSellerChangeInput = {
  change_id: string
  /** Our team decides; only the seller cancels, and only their own request. */
  action: "approve" | "reject" | "cancel"
  actor_id: string
  seller_id?: string
  note?: string | null
}

type DecideUndo = {
  change: { id: string; status: "pending"; decided_by: null; decided_at: null; decision_note: null }
  also_cancelled: string[]
  seller?: Record<string, unknown> & { id: string }
  bank?: { on: string; off: string[] }
  check_id?: string
}

async function undoDecision(sellers: SellerModuleService, undo: DecideUndo) {
  if (undo.check_id) await sellers.deleteSellerChecks(undo.check_id)
  if (undo.bank) await sellers.updateSellerBankAccounts([{ id: undo.bank.on, is_active: false }, ...undo.bank.off.map((id) => ({ id, is_active: true }))])
  if (undo.seller) await sellers.updateSellers(undo.seller as never)
  await sellers.updateSellerChanges([undo.change, ...undo.also_cancelled.map((id) => ({ ...undo.change, id }))])
}

const decideStep = createStep(
  "decide-seller-change",
  async (input: DecideSellerChangeInput, { container }) => {
    const sellers = sellersOf(container)
    const find = async () => {
      const [row] = (await sellers.listSellerChanges({ id: input.change_id, ...(input.action === "cancel" ? { seller_id: input.seller_id ?? "" } : {}) }, { take: 1 })) as unknown as ChangeRow[]
      if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Request not found.")
      return row
    }
    const done = await locked(container, (await find()).seller_id, async () => {
      const row = await find()
      if (row.status !== "pending") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This request is already ${row.status}.`)
      const now = new Date()
      const undo: DecideUndo = { change: { id: row.id, status: "pending", decided_by: null, decided_at: null, decision_note: null }, also_cancelled: [] }
      const status = input.action === "approve" ? "approved" : input.action === "reject" ? "rejected" : "cancelled"
      try {
        if (input.action === "approve") await apply(container as MedusaContainer, sellers, row, input.actor_id, now, undo)
        await sellers.updateSellerChanges({ id: row.id, status, decided_by: input.actor_id, decided_at: now, decision_note: input.note ?? null })
      } catch (e) {
        await undoDecision(sellers, undo)
        throw e
      }
      return { result: { id: row.id, seller_id: row.seller_id, kind: row.kind as ChangeKind, status }, undo }
    })
    return new StepResponse(done.result, done.undo)
  },
  async (undo: DecideUndo | undefined, { container }) => {
    if (undo) await undoDecision(sellersOf(container), undo)
  }
)

/** Puts an approved change into force. */
async function apply(container: MedusaContainer, sellers: SellerModuleService, row: ChangeRow, adminId: string, now: Date, undo: DecideUndo) {
  const seller = await sellers.retrieveSeller(row.seller_id, { relations: ["bank_accounts"] })
  if (!CAN_CHANGE.includes(seller.status)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This seller is ${seller.status.replace("_", " ")}, so the change can't be approved.`)
  const checked = async (type: "bank_account" | "gstin", subject_id: string) => {
    const check = await sellers.createSellerChecks({ seller_id: seller.id, type, subject_id, status: "verified", method: "manual", notes: "Changed in Settings", checked_by: adminId, checked_at: now })
    undo.check_id = check.id
  }
  if (row.kind === "bank") {
    const { bank_account_id } = row.details as BankDetails
    const off = (seller.bank_accounts ?? []).filter((b) => b?.is_active).map((b) => b!.id)
    undo.bank = { on: bank_account_id, off }
    await sellers.updateSellerBankAccounts([...off.map((id) => ({ id, is_active: false })), { id: bank_account_id, is_active: true }])
    // The 24-hour hold runs on, however soon we approve.
    await checked("bank_account", bank_account_id)
    return
  }
  if (row.kind === "business") {
    const d = row.details as BusinessDetails
    undo.seller = { id: seller.id, legal_name: seller.legal_name, display_name: seller.display_name, city: seller.city, state: seller.state, gstin_encrypted: seller.gstin_encrypted, gstin_hash: seller.gstin_hash, gstin_last4: seller.gstin_last4 }
    await uniqueOr(
      () =>
        sellers.updateSellers({
          id: seller.id,
          legal_name: d.legal_name,
          display_name: d.display_name,
          city: d.city,
          ...(d.gstin_hash ? { state: d.state, gstin_encrypted: d.gstin_encrypted, gstin_hash: d.gstin_hash, gstin_last4: d.gstin_last4 } : {}),
        }),
      "Another seller already uses this GSTIN."
    )
    if (d.gstin_hash) await checked("gstin", d.gstin_hash)
    return
  }
  // Something may have come in since they asked.
  const open = await closingBlockers(container, seller.id, now)
  if (open.length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This account can't close yet: ${open.map((b) => b.text).join(", ")}.`)
  const others = await sellers.listSellerChanges({ seller_id: seller.id, status: "pending", id: { $ne: row.id } }, { select: ["id"] })
  undo.also_cancelled = others.map((o) => o.id)
  if (others.length) await sellers.updateSellerChanges(others.map((o) => ({ id: o.id, status: "cancelled" as const, decided_by: adminId, decided_at: now })))
  undo.seller = { id: seller.id, status: seller.status }
  await sellers.updateSellers({ id: seller.id, status: "closed" })
}

export const decideSellerChangeWorkflow = createWorkflow("decide-seller-change", (input: DecideSellerChangeInput) => {
  const result = decideStep(input)
  takeProductsOffSaleStep(
    transform({ input, result }, ({ input, result }) => ({ seller_id: result.seller_id, actor: input.actor_id, actor_type: "admin" as const, run: result.kind === "close" && result.status === "approved" }))
  )
  emitEventStep(
    transform({ input, result }, ({ input, result }) => ({
      eventName: "seller.change_decided",
      data: { seller_id: result.seller_id, change_id: result.id, kind: result.kind, status: result.status, note: input.note ?? null },
    }))
  )
  return new WorkflowResponse(result)
})

// ---------------------------------------------------------------------------
// Pickup address: used from the next pickup, no check needed
// ---------------------------------------------------------------------------

export type ChangePickupInput = { seller_id: string; pickup: AddressData }
type PickupUndo = { created: string[]; removed: string[]; location?: { id: string; address: Record<string, unknown> } }

const locationAddress = (a: AddressData) => ({
  address_1: a.address_1,
  address_2: a.address_2 ?? null,
  city: a.city,
  province: `in-${a.state.toLowerCase()}`,
  postal_code: a.pincode,
  country_code: "IN",
})

async function undoPickup(container: { resolve: (k: string) => any }, undo: PickupUndo) {
  const sellers = sellersOf(container)
  if (undo.created.length) await sellers.deleteSellerAddresses(undo.created)
  if (undo.removed.length) await sellers.restoreSellerAddresses(undo.removed)
  if (undo.location) await container.resolve(Modules.STOCK_LOCATION).updateStockLocations(undo.location.id, { address: undo.location.address })
}

const changePickupStep = createStep(
  "change-seller-pickup-address",
  async (input: ChangePickupInput, { container }) =>
    locked(container, input.seller_id, async () => {
      const sellers = sellersOf(container)
      const undo: PickupUndo = { created: [], removed: [] }
      try {
        const addresses = await sellers.listSellerAddresses({ seller_id: input.seller_id })
        const old = addresses.filter((a) => a.type === "pickup")
        const { contact_name, phone, address_1, address_2, landmark, city, state, pincode } = input.pickup
        const rows: Parameters<typeof sellers.createSellerAddresses>[0] & unknown[] = [
          { seller_id: input.seller_id, type: "pickup" as const, is_default: true, contact_name, phone, address_1, address_2, landmark, city, state, pincode },
        ]
        // Invoices print the registered address. If the pickup address stood in for it, keep it as the registered one.
        if (old[0] && !addresses.some((a) => a.type === "registered")) {
          const o = old[0]
          rows.push({ seller_id: input.seller_id, type: "registered" as const, is_default: false, contact_name: o.contact_name, phone: o.phone, address_1: o.address_1, address_2: o.address_2, landmark: o.landmark, city: o.city, state: o.state, pincode: o.pincode })
        }
        if (old.length) {
          await sellers.softDeleteSellerAddresses(old.map((a) => a.id))
          undo.removed = old.map((a) => a.id)
        }
        undo.created = (await sellers.createSellerAddresses(rows)).map((a) => a.id)
        const locationId = await findSellerStockLocation(container as MedusaContainer, input.seller_id)
        if (locationId) {
          const stock = container.resolve(Modules.STOCK_LOCATION)
          const before = (await stock.retrieveStockLocation(locationId, { relations: ["address"] })).address
          await stock.updateStockLocations(locationId, { address: locationAddress(input.pickup) as never })
          if (before) {
            undo.location = { id: locationId, address: { address_1: before.address_1, address_2: before.address_2, city: before.city, province: before.province, postal_code: before.postal_code, country_code: before.country_code } }
          }
        }
        return new StepResponse({ address_id: undo.created[0] }, undo)
      } catch (e) {
        await undoPickup(container, undo)
        throw e
      }
    }),
  async (undo: PickupUndo | undefined, { container }) => {
    if (undo) await undoPickup(container, undo)
  }
)

export const changeSellerPickupWorkflow = createWorkflow("change-seller-pickup-address", (input: ChangePickupInput) => {
  const changed = changePickupStep(input)
  emitEventStep(transform({ input, changed }, ({ input, changed }) => ({ eventName: "seller.account_notice", data: { seller_id: input.seller_id, what: "pickup", key: changed.address_id } })))
  return new WorkflowResponse(changed)
})

// ---------------------------------------------------------------------------
// The contact, website and MSME number shoppers see (#281): in use at once, the old ones kept (EC-305)
// ---------------------------------------------------------------------------

export type ChangePublicDetailsInput = { seller_id: string; seller_user_id: string; details: SellerPublicDetailsType }
type SellerPublicFields = { id: string; grievance_contact: Record<string, unknown> | null; website: string | null; msme_number: string | null }
type PublicDetailsUndo = { change_id: string; previous: SellerPublicFields }

const changePublicDetailsStep = createStep(
  "change-seller-public-details",
  async ({ seller_id, seller_user_id, details }: ChangePublicDetailsInput, { container }) =>
    locked(container, seller_id, async () => {
      const sellers = sellersOf(container)
      const { id, grievance_contact, website, msme_number } = await sellers.retrieveSeller(seller_id)
      const c = grievance_contact as SellerPublicDetailsType["contact"] | null
      const same = c?.name === details.contact.name && c.phone === details.contact.phone && c.email === details.contact.email && website === details.website && msme_number === details.msme_number
      if (same) return new StepResponse<{ changed: boolean }, PublicDetailsUndo | null>({ changed: false }, null)
      const previous: SellerPublicFields = { id, grievance_contact, website, msme_number }
      // The record first: if the update fails, no old value is lost.
      const change = await sellers.createSellerContactChanges({ seller_id, before: { contact: grievance_contact, website, msme_number }, after: details, changed_by: seller_user_id })
      try {
        await sellers.updateSellers({ id, grievance_contact: details.contact, website: details.website, msme_number: details.msme_number })
      } catch (e) {
        await sellers.deleteSellerContactChanges(change.id)
        throw e
      }
      return new StepResponse<{ changed: boolean }, PublicDetailsUndo | null>({ changed: true }, { change_id: change.id, previous })
    }),
  async (undo: PublicDetailsUndo | null | undefined, { container }) => {
    if (!undo) return
    const sellers = sellersOf(container)
    await sellers.updateSellers(undo.previous)
    await sellers.deleteSellerContactChanges(undo.change_id)
  }
)

export const changePublicDetailsWorkflow = createWorkflow("change-seller-public-details", (input: ChangePublicDetailsInput) => new WorkflowResponse(changePublicDetailsStep(input)))
