import { model } from "@medusajs/framework/utils"
import SellerAddress from "./seller-address"
import SellerAgreement from "./seller-agreement"
import SellerBankAccount from "./seller-bank-account"
import SellerCheck from "./seller-check"
import SellerDocument from "./seller-document"
import SellerUser from "./seller-user"

/**
 * A seller on the marketplace (backend-schema §3.3). Products, stock
 * locations and orders link to it; a seller user sees only its own data.
 *
 * Sign-up (board #97) fills the business fields step by step. GSTIN and PAN
 * are stored encrypted with a keyed lookup hash and last 4 for display
 * (src/lib/sensitive-data.ts, ADR-005); they are verified by the admin.
 */
const Seller = model
  .define("seller", {
    id: model.id({ prefix: "sel" }).primaryKey(),
    handle: model.text().unique(),
    display_name: model.text(),
    legal_name: model.text().nullable(),
    city: model.text().nullable(),
    // ISO 3166-2 state code without "IN-", e.g. "KL" (used for GST later)
    state: model.text().nullable(),
    status: model
      .enum(["draft", "submitted", "in_review", "needs_changes", "approved", "restricted", "paused", "suspended", "closed"])
      .default("draft"),
    business_type: model
      .enum(["individual", "proprietorship", "partnership", "llp", "private_limited", "public_limited"])
      .nullable(),
    gstin_encrypted: model.text().nullable(),
    gstin_hash: model.text().nullable(),
    gstin_last4: model.text().nullable(),
    pan_encrypted: model.text().nullable(),
    pan_hash: model.text().nullable(),
    pan_last4: model.text().nullable(),
    // [{ seller_id, on, at }]: GSTIN or PAN refused because another seller has it (#130); admin only
    id_clashes: model.json().nullable(),
    // Highest sign-up step completed (0 = none), for save and resume
    onboarding_step: model.number().default(0),
    submitted_at: model.dateTime().nullable(),
    // Set by the verification queue (#102)
    approved_at: model.dateTime().nullable(),
    approved_by: model.text().nullable(),
    // Message to the seller when changes are requested
    review_note: model.text().nullable(),
    // { channels: ["email", "whatsapp", "sms"] } the seller chose (#106); null = email only
    notification_channels: model.json().nullable(),
    // Step 4: what they sell decides which documents are required
    selling_categories: model.json().nullable(),
    sells_other_brands: model.boolean().nullable(),
    // { name, phone, email }: customer care and complaints, shown to shoppers on product and order pages (legal requirement, #281)
    grievance_contact: model.json().nullable(),
    // Shown to shoppers too (#281): own website and Udyam (MSME) number, both optional
    website: model.text().nullable(),
    msme_number: model.text().nullable(),
    // Admin can turn cash on delivery off for all of this seller's products (#89)
    cod_allowed: model.boolean().default(true),
    // Working days, order cut-off, packing days and own holidays (#116, schema DispatchSettings); null = defaults
    dispatch_settings: model.json().nullable(),
    // Vacation (#116) as India dates: first day away and first day back; products are hidden in between
    vacation_from: model.text().nullable(),
    vacation_until: model.text().nullable(),
    // No payout before this moment: 24 hours after a bank account change was asked for (#131)
    payouts_held_until: model.dateTime().nullable(),
    users: model.hasMany(() => SellerUser, { mappedBy: "seller" }),
    addresses: model.hasMany(() => SellerAddress, { mappedBy: "seller" }),
    bank_accounts: model.hasMany(() => SellerBankAccount, { mappedBy: "seller" }),
    documents: model.hasMany(() => SellerDocument, { mappedBy: "seller" }),
    checks: model.hasMany(() => SellerCheck, { mappedBy: "seller" }),
    agreements: model.hasMany(() => SellerAgreement, { mappedBy: "seller" }),
  })
  .indexes([
    { on: ["status"] },
    // One seller per GSTIN and per PAN, enforced by the database so two
    // sign-ups at the same moment can't both pass the check.
    { on: ["gstin_hash"], unique: true, where: "deleted_at IS NULL AND gstin_hash IS NOT NULL" },
    { on: ["pan_hash"], unique: true, where: "deleted_at IS NULL AND pan_hash IS NOT NULL" },
  ])

export default Seller
