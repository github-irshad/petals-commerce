import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { setAuthAppMetadataStep } from "@medusajs/medusa/core-flows"
import { MedusaError } from "@medusajs/framework/utils"
import { randomBytes } from "node:crypto"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { SELLER_ACTOR } from "../lib/seller-context"
import type { IdClash } from "../lib/seller-repeat"
import { encrypt, last4, lookupHash } from "../lib/sensitive-data"

// ---------------------------------------------------------------------------
// Registration: a signed-up seller login creates a draft seller + owner user
// ---------------------------------------------------------------------------

export type RegisterSellerInput = {
  auth_identity_id: string
  email: string
  name: string
  phone: string
  display_name: string
}

function handleFrom(name: string) {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "seller"
  return `${base}-${randomBytes(3).toString("hex")}`
}

const createSellerAndOwnerStep = createStep(
  "create-seller-and-owner",
  async (input: RegisterSellerInput, { container }) => {
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    const [existing] = await sellers.listSellerUsers({ email: input.email }, { select: ["id"] })
    if (existing) {
      throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, "A seller account already uses this email.")
    }
    const seller = await sellers.createSellers({
      handle: handleFrom(input.display_name),
      display_name: input.display_name,
      status: "draft",
    })
    const user = await uniqueOr(() => sellers.createSellerUsers({
      seller_id: seller.id,
      email: input.email,
      name: input.name,
      phone: input.phone,
      role: "owner",
      status: "active",
    }), "A seller account already uses this email.").catch(async (error) => {
      await sellers.deleteSellers(seller.id)
      throw error
    })
    return new StepResponse({ seller, user }, { sellerId: seller.id, userId: user.id })
  },
  async (ids, { container }) => {
    if (!ids) return
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    await sellers.deleteSellerUsers(ids.userId)
    await sellers.deleteSellers(ids.sellerId)
  }
)

export const registerSellerWorkflow = createWorkflow("register-seller", (input: RegisterSellerInput) => {
  const created = createSellerAndOwnerStep(input)
  setAuthAppMetadataStep({
    authIdentityId: input.auth_identity_id,
    actorType: SELLER_ACTOR,
    value: created.user.id,
  })
  return new WorkflowResponse(created)
})

// ---------------------------------------------------------------------------
// Sign-up steps 1–3 (documents = #100, agreement = #103 plug in later)
// ---------------------------------------------------------------------------

export type BusinessStepData = {
  business_type: "individual" | "proprietorship" | "partnership" | "llp" | "private_limited" | "public_limited"
  legal_name: string
  display_name: string
  gstin: string
  pan: string
  city: string
  state: string
}

export type AddressData = {
  contact_name: string
  phone: string
  address_1: string
  address_2?: string | null
  landmark?: string | null
  city: string
  state: string
  pincode: string
}

export type PickupStepData = { pickup: AddressData; registered?: AddressData | null }

export type BankStepData = { account_holder: string; account_number: string; ifsc: string }

export type SaveStepInput =
  | { seller_id: string; step: "business"; data: BusinessStepData }
  | { seller_id: string; step: "pickup_address"; data: PickupStepData }
  | { seller_id: string; step: "bank"; data: BankStepData }

const STEP_NUMBER = { business: 1, pickup_address: 2, bank: 3 } as const

/** Turns a unique-index violation (two sign-ups at once) into a clear error. */
export async function uniqueOr<T>(work: () => Promise<T>, message: string): Promise<T> {
  try {
    return await work()
  } catch (error) {
    const text = `${(error as { code?: string })?.code ?? ""} ${(error as Error)?.message ?? ""}`
    if (/23505|unique|duplicate/i.test(text)) {
      throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, message)
    }
    throw error
  }
}

const saveStep = createStep(
  "save-seller-onboarding-step",
  async (input: SaveStepInput, { container }) => {
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    const before = await sellers.retrieveSeller(input.seller_id, {
      relations: ["addresses", "bank_accounts"],
    })
    if (!["draft", "needs_changes"].includes(before.status)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Your application is under review. Contact support to change these details."
      )
    }

    const undo: { sellerFields?: Record<string, unknown>; createdAddressIds?: string[]; deletedAddresses?: unknown[]; createdBankIds?: string[]; deactivatedBankIds?: string[] } = {}
    const nextStep = Math.max(before.onboarding_step ?? 0, STEP_NUMBER[input.step])

    if (input.step === "business") {
      const d = input.data
      const gstinHash = lookupHash(d.gstin)
      const panHash = lookupHash(d.pan)
      const clash = await sellers.listSellers({ $or: [{ gstin_hash: gstinHash }, { pan_hash: panHash }] }, { select: ["id", "gstin_hash", "pan_hash"] })
      const others = clash.filter((s) => s.id !== input.seller_id)
      if (others.length) {
        // Kept for our team even though the step is refused (#130): the applicant may come back with other numbers.
        const known = ((before.id_clashes as IdClash[] | null) ?? []).slice(-50)
        const tried = others.flatMap((s) => [...(s.gstin_hash === gstinHash ? ["gstin" as const] : []), ...(s.pan_hash === panHash ? ["pan" as const] : [])].map((on) => ({ seller_id: s.id, on, at: new Date().toISOString() })))
        const fresh = tried.filter((t) => !known.some((k) => k.seller_id === t.seller_id && k.on === t.on))
        if (fresh.length) await sellers.updateSellers({ id: input.seller_id, id_clashes: [...known, ...fresh] as never })
        throw new MedusaError(
          MedusaError.Types.DUPLICATE_ERROR,
          "We couldn't accept these GSTIN and PAN details online. Please contact seller support and we'll check them with you."
        )
      }
      undo.sellerFields = {
        business_type: before.business_type, legal_name: before.legal_name, display_name: before.display_name,
        gstin_encrypted: before.gstin_encrypted, gstin_hash: before.gstin_hash, gstin_last4: before.gstin_last4,
        pan_encrypted: before.pan_encrypted, pan_hash: before.pan_hash, pan_last4: before.pan_last4,
        city: before.city, state: before.state, onboarding_step: before.onboarding_step,
      }
      await uniqueOr(() => sellers.updateSellers({
        id: input.seller_id,
        business_type: d.business_type,
        legal_name: d.legal_name,
        display_name: d.display_name,
        gstin_encrypted: encrypt(d.gstin),
        gstin_hash: gstinHash,
        gstin_last4: last4(d.gstin),
        pan_encrypted: encrypt(d.pan),
        pan_hash: panHash,
        pan_last4: last4(d.pan),
        city: d.city,
        state: d.state,
        onboarding_step: nextStep,
      }), "We couldn't accept these GSTIN and PAN details online. Please contact seller support and we'll check them with you.")
    }

    if (input.step === "pickup_address") {
      const old = (before.addresses ?? []).filter(Boolean)
      undo.deletedAddresses = old.map((a) => ({ ...a, seller: undefined }))
      if (old.length) await sellers.deleteSellerAddresses(old.map((a) => a!.id))
      const rows = [
        { ...input.data.pickup, type: "pickup" as const, is_default: true, seller_id: input.seller_id },
        ...(input.data.registered
          ? [{ ...input.data.registered, type: "registered" as const, is_default: false, seller_id: input.seller_id }]
          : []),
      ]
      const created = await sellers.createSellerAddresses(rows)
      undo.createdAddressIds = created.map((a) => a.id)
      undo.sellerFields = { onboarding_step: before.onboarding_step }
      await sellers.updateSellers({ id: input.seller_id, onboarding_step: nextStep })
    }

    if (input.step === "bank") {
      const active = (before.bank_accounts ?? []).filter((b) => b?.is_active)
      undo.deactivatedBankIds = active.map((b) => b!.id)
      if (active.length) {
        await sellers.updateSellerBankAccounts(active.map((b) => ({ id: b!.id, is_active: false })))
      }
      const created = await sellers.createSellerBankAccounts({
        seller_id: input.seller_id,
        account_holder: input.data.account_holder,
        account_number_encrypted: encrypt(input.data.account_number),
        account_number_hash: lookupHash(input.data.account_number),
        account_last4: last4(input.data.account_number),
        ifsc: input.data.ifsc,
        is_active: true,
      })
      undo.createdBankIds = [created.id]
      undo.sellerFields = { onboarding_step: before.onboarding_step }
      await sellers.updateSellers({ id: input.seller_id, onboarding_step: nextStep })
    }

    return new StepResponse({ seller_id: input.seller_id }, { sellerId: input.seller_id, undo })
  },
  async (data, { container }) => {
    if (!data) return
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    const { undo, sellerId } = data
    if (undo.createdAddressIds?.length) await sellers.deleteSellerAddresses(undo.createdAddressIds)
    if (undo.deletedAddresses?.length) await sellers.restoreSellerAddresses((undo.deletedAddresses as { id: string }[]).map((a) => a.id))
    if (undo.createdBankIds?.length) await sellers.deleteSellerBankAccounts(undo.createdBankIds)
    if (undo.deactivatedBankIds?.length) {
      await sellers.updateSellerBankAccounts(undo.deactivatedBankIds.map((id) => ({ id, is_active: true })))
    }
    if (undo.sellerFields) await sellers.updateSellers({ id: sellerId, ...undo.sellerFields })
  }
)

export const saveSellerOnboardingStepWorkflow = createWorkflow(
  "save-seller-onboarding-step",
  (input: SaveStepInput) => new WorkflowResponse(saveStep(input))
)
