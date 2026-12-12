import type { MedusaContainer } from "@medusajs/framework/types"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"

/**
 * The seller's sign-up progress for save and resume. Sensitive values are
 * never returned in full: GSTIN, PAN and account numbers show last 4 only.
 * Steps 4 (documents, board #100) and 5 (agreement, #103) are listed but
 * not yet available.
 */
export async function getOnboardingSummary(container: MedusaContainer, sellerId: string) {
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const s = await sellers.retrieveSeller(sellerId, { relations: ["addresses", "bank_accounts"] })
  const pickup = (s.addresses ?? []).find((a) => a?.type === "pickup") ?? null
  const registered = (s.addresses ?? []).find((a) => a?.type === "registered") ?? null
  const bank = (s.bank_accounts ?? []).find((b) => b?.is_active) ?? null
  const strip = (a: typeof pickup) =>
    a && {
      contact_name: a.contact_name, phone: a.phone, address_1: a.address_1, address_2: a.address_2,
      landmark: a.landmark, city: a.city, state: a.state, pincode: a.pincode,
    }
  const editable = ["draft", "needs_changes"].includes(s.status)

  return {
    status: s.status,
    editable,
    completed_step: s.onboarding_step ?? 0,
    steps: [
      { key: "business", number: 1, available: true, done: !!s.gstin_hash },
      { key: "pickup_address", number: 2, available: true, done: !!pickup },
      { key: "bank", number: 3, available: true, done: !!bank },
      { key: "documents", number: 4, available: false, done: false },
      { key: "agreement", number: 5, available: false, done: false },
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
  }
}
