import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { SELLER_MODULE } from "../../../../../../modules/seller"
import type SellerModuleService from "../../../../../../modules/seller/service"
import { decrypt } from "../../../../../../lib/sensitive-data"
import { allVerified, verificationRequirements } from "../../../../../../lib/seller-verification"
import { repeatMatches } from "../../../../../../lib/seller-repeat"
import { DOCUMENT_LABELS } from "../../../../../../lib/seller-documents"
import { actorNames } from "../../../../../../lib/audit/view"
import { parseSellerId } from "../../validators"

/**
 * GET /admin/v1/sellers/:id/verification: everything the admin needs to
 * verify a seller by call or in person. GSTIN, PAN and the account number
 * are shown in full here only (admin, never cached); everywhere else they
 * are last 4.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const sellers: SellerModuleService = req.scope.resolve(SELLER_MODULE)
  const s = await sellers.retrieveSeller(parseSellerId(req.params.id), {
    relations: ["users", "addresses", "bank_accounts", "documents", "checks", "agreements"],
  })
  const [repeats, names, contactChanges] = await Promise.all([
    repeatMatches(req.scope, [s.id]),
    actorNames(req.scope, (s.checks ?? []).filter(Boolean).map((c) => ({ actor_type: "admin", actor_id: c!.checked_by }))),
    sellers.listSellerContactChanges({ seller_id: s.id }, { select: ["id", "before", "after", "changed_by", "created_at"], order: { created_at: "DESC", id: "DESC" }, take: 20 }),
  ])
  const requirements = verificationRequirements(s as never)
  const owner = (s.users ?? []).find((u) => u?.role === "owner") ?? null
  const bank = (s.bank_accounts ?? []).find((b) => b?.is_active) ?? null
  const reveal = (v: string | null | undefined) => (v ? decrypt(v) : null)

  res.setHeader("Cache-Control", "no-store")
  res.json({
    seller: {
      id: s.id,
      status: s.status,
      display_name: s.display_name,
      legal_name: s.legal_name,
      business_type: s.business_type,
      city: s.city,
      state: s.state,
      gstin: reveal(s.gstin_encrypted),
      pan: reveal(s.pan_encrypted),
      selling_categories: s.selling_categories ?? [],
      sells_other_brands: s.sells_other_brands,
      grievance_contact: s.grievance_contact,
      submitted_at: s.submitted_at,
      approved_at: s.approved_at,
      review_note: s.review_note,
    },
    owner: owner && { id: owner.id, name: owner.name, email: owner.email, phone: owner.phone, email_verified_at: owner.email_verified_at },
    addresses: (s.addresses ?? []).filter(Boolean).map((a) => ({
      type: a!.type, contact_name: a!.contact_name, phone: a!.phone, address_1: a!.address_1, address_2: a!.address_2,
      landmark: a!.landmark, city: a!.city, state: a!.state, pincode: a!.pincode,
    })),
    bank_account: bank && { id: bank.id, account_holder: bank.account_holder, account_number: reveal(bank.account_number_encrypted), ifsc: bank.ifsc },
    documents: (s.documents ?? [])
      .filter((d) => d && d.status !== "replaced")
      .map((d) => ({ id: d!.id, type: d!.type, label: DOCUMENT_LABELS[d!.type], status: d!.status, mime_type: d!.mime_type, uploaded_at: d!.created_at })),
    requirements,
    // Suspended sellers and rejected applicants sharing a detail with this one (#130): look before approving.
    repeat_account: repeats.get(s.id) ?? [],
    agreements: (s.agreements ?? [])
      .filter(Boolean)
      .sort((a, b) => new Date(b!.signed_at).getTime() - new Date(a!.signed_at).getTime())
      .map((a) => ({ version: a!.version, signed_at: a!.signed_at, signed_name: a!.signed_name, content_hash: a!.content_hash, ip: a!.ip })),
    // What shoppers saw before and after each change by the seller, newest 20 (EC-305)
    contact_changes: contactChanges.map((c) => ({ id: c.id, before: c.before, after: c.after, changed_by: c.changed_by, changed_at: c.created_at })),
    can_approve: ["submitted", "in_review"].includes(s.status) && allVerified(requirements),
    history: (s.checks ?? [])
      .filter(Boolean)
      // Newest first; the id keeps the order stable when two entries share a millisecond.
      .sort((a, b) => new Date(b!.checked_at).getTime() - new Date(a!.checked_at).getTime() || (b!.id > a!.id ? 1 : b!.id < a!.id ? -1 : 0))
      .map((c) => ({ id: c!.id, type: c!.type, subject_id: c!.subject_id, status: c!.status, method: c!.method, notes: c!.notes, checked_by: c!.checked_by, checked_by_name: names.get(c!.checked_by) ?? null, checked_at: c!.checked_at })),
  })
}
