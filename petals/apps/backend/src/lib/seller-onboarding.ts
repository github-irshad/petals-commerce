import type { MedusaContainer } from "@medusajs/framework/types"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { DOCUMENT_LABELS, requiredDocuments } from "./seller-documents"
import { verificationRequirements } from "./seller-verification"
import { POLICY_MODULE } from "../modules/policy"
import type PolicyModuleService from "../modules/policy/service"

/**
 * The seller's sign-up progress for save and resume. Sensitive values are
 * never returned in full: GSTIN, PAN and account numbers show last 4 only.
 * Step 5 (agreement, #103) is listed but not yet available.
 */
export async function getOnboardingSummary(container: MedusaContainer, sellerId: string, sellerUserId?: string) {
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const s = await sellers.retrieveSeller(sellerId, { relations: ["users", "addresses", "bank_accounts", "documents", "checks", "agreements"] })
  const pickup = (s.addresses ?? []).find((a) => a?.type === "pickup") ?? null
  const registered = (s.addresses ?? []).find((a) => a?.type === "registered") ?? null
  const bank = (s.bank_accounts ?? []).find((b) => b?.is_active) ?? null
  const strip = (a: typeof pickup) =>
    a && {
      contact_name: a.contact_name, phone: a.phone, address_1: a.address_1, address_2: a.address_2,
      landmark: a.landmark, city: a.city, state: a.state, pincode: a.pincode,
    }
  const editable = ["draft", "needs_changes"].includes(s.status)
  const profileSet = Array.isArray(s.selling_categories) && s.sells_other_brands !== null && !!s.grievance_contact
  const required = requiredDocuments({
    selling_categories: s.selling_categories as string[] | null,
    sells_other_brands: s.sells_other_brands,
  })
  const current = (s.documents ?? []).filter((d) => d && d.status !== "replaced")
  const documents = required.map((type) => {
    const doc = current.find((d) => d!.type === type)
    return { type, label: DOCUMENT_LABELS[type], status: doc?.status ?? "missing", review_note: doc?.review_note ?? null }
  })
  const documentsDone = profileSet && documents.every((d) => d.status === "uploaded" || d.status === "accepted")

  // Seller agreement (#103): the version in force and the latest one signed.
  const policies: PolicyModuleService = container.resolve(POLICY_MODULE)
  const currentAgreement = await policies.currentVersion("seller_agreement")
  const signed = (s.agreements ?? [])
    .filter(Boolean)
    .sort((a, b) => new Date(b!.signed_at).getTime() - new Date(a!.signed_at).getTime())[0]
  const agreementDone = !!currentAgreement && signed?.version === currentAgreement.version
  const me = sellerUserId ? (s.users ?? []).find((u) => u?.id === sellerUserId) : null
  return {
    // Whether the signed-in user has confirmed their email (#201)
    email_verified: me ? !!me.email_verified_at : null,
    email: me?.email ?? null,
    status: s.status,
    editable,
    // When the admin asks for changes (#102): their message; rejected documents carry their own note below
    review_note: s.status === "needs_changes" ? s.review_note : null,
    changes_requested:
      s.status === "needs_changes"
        ? verificationRequirements(s as never)
            .filter((r) => r.status === "rejected")
            .map((r) => ({ type: r.type, document_type: r.document_type ?? null, label: r.label, note: r.notes }))
        : [],
    completed_step: s.onboarding_step ?? 0,
    steps: [
      { key: "business", number: 1, available: true, done: !!s.gstin_hash },
      { key: "pickup_address", number: 2, available: true, done: !!pickup },
      { key: "bank", number: 3, available: true, done: !!bank },
      { key: "documents", number: 4, available: true, done: documentsDone },
      { key: "agreement", number: 5, available: !!currentAgreement, done: agreementDone },
    ],
    business: s.gstin_hash
      ? {
          business_type: s.business_type,
          legal_name: s.legal_name,
          display_name: s.display_name,
          gstin_last4: s.gstin_last4,
          pan_last4: s.pan_last4,
          city: s.city,
          state: s.state,
        }
      : null,
    pickup_address: strip(pickup),
    registered_address: strip(registered),
    bank: bank ? { account_holder: bank.account_holder, account_last4: bank.account_last4, ifsc: bank.ifsc } : null,
    agreement: {
      current_version: currentAgreement?.version ?? null,
      signed_version: signed?.version ?? null,
      signed_at: signed?.signed_at ?? null,
      // An approved seller asked to accept a newer version
      needs_acceptance: !!currentAgreement && !agreementDone,
    },
    documents: {
      selling_categories: (s.selling_categories as string[] | null) ?? null,
      sells_other_brands: s.sells_other_brands,
      grievance_contact: s.grievance_contact,
      required: documents,
    },
  }
}
