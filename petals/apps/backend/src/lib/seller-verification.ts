import { DOCUMENT_LABELS, requiredDocuments, type DocumentType } from "./seller-documents"

/**
 * What must be verified before a seller can be approved (board #102), worked
 * out from the seller's current details. Each requirement has a subject
 * (the user, the GSTIN/PAN hash, the active bank account or the current
 * document), so changing a detail after it was verified makes it pending
 * again.
 */
export type CheckType = "email" | "gstin" | "pan" | "bank_account" | "document" | "identity_call"
export type Requirement = {
  type: CheckType
  subject_id: string | null
  label: string
  document_type?: DocumentType
  status: "pending" | "verified" | "rejected"
  notes: string | null
  checked_by: string | null
  checked_at: Date | null
}

type CheckRow = {
  type: string
  subject_id: string | null
  status: string
  notes: string | null
  checked_by: string
  checked_at: Date | string
}

type SellerForReview = {
  gstin_hash?: string | null
  pan_hash?: string | null
  selling_categories?: unknown
  sells_other_brands?: boolean | null
  users?: ({ id: string; role: string; email: string } | null)[] | null
  bank_accounts?: ({ id: string; is_active: boolean } | null)[] | null
  documents?: ({ id: string; type: DocumentType; status: string } | null)[] | null
  checks?: (CheckRow | null)[] | null
}

/** The latest check row for a type and subject, if any. */
export function latestCheck(checks: (CheckRow | null)[] | null | undefined, type: string, subject: string | null) {
  return (checks ?? [])
    .filter((c): c is CheckRow => !!c && c.type === type && (c.subject_id ?? null) === subject)
    .sort((a, b) => new Date(b.checked_at).getTime() - new Date(a.checked_at).getTime())[0]
}

export function verificationRequirements(seller: SellerForReview): Requirement[] {
  const owner = (seller.users ?? []).find((u) => u?.role === "owner") ?? null
  const bank = (seller.bank_accounts ?? []).find((b) => b?.is_active) ?? null
  const docs = (seller.documents ?? []).filter((d) => d && d.status !== "replaced")
  const wanted: Omit<Requirement, "status" | "notes" | "checked_by" | "checked_at">[] = [
    { type: "identity_call", subject_id: null, label: "Identity confirmed in person or by call" },
    { type: "email", subject_id: owner?.id ?? null, label: "Owner's email" },
    { type: "gstin", subject_id: seller.gstin_hash ?? null, label: "GSTIN" },
    { type: "pan", subject_id: seller.pan_hash ?? null, label: "PAN" },
    { type: "bank_account", subject_id: bank?.id ?? null, label: "Bank account" },
    ...requiredDocuments({
      selling_categories: seller.selling_categories as string[] | null,
      sells_other_brands: seller.sells_other_brands,
    }).map((t) => ({
      type: "document" as const,
      document_type: t,
      subject_id: docs.find((d) => d!.type === t)?.id ?? null,
      label: DOCUMENT_LABELS[t],
    })),
  ]
  return wanted.map((w) => {
    // A requirement with nothing to check yet (e.g. no document) stays pending.
    const needsSubject = w.type !== "identity_call"
    const last = needsSubject && !w.subject_id ? undefined : latestCheck(seller.checks, w.type, w.subject_id)
    return {
      ...w,
      status: (last?.status as Requirement["status"]) ?? "pending",
      notes: last?.notes ?? null,
      checked_by: last?.checked_by ?? null,
      checked_at: last ? new Date(last.checked_at) : null,
    }
  })
}

export const allVerified = (reqs: Requirement[]) => reqs.every((r) => r.status === "verified")
