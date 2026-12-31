import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

/* Seller applications (#102, EC-260) through /admin/v1/seller-verification and /admin/v1/sellers/:id/verification. */

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(String(body?.message ?? "") || "Something went wrong. Please try again.")
  return body as T
}

export type CheckType = "identity_call" | "email" | "gstin" | "pan" | "bank_account" | "document"
export type RepeatMatch = { seller_id: string; display_name: string; legal_name: string | null; status: "suspended" | "rejected"; on: string[] }
export type ApplicationRow = {
  id: string
  display_name: string
  legal_name: string | null
  city: string | null
  state: string | null
  status: string
  submitted_at: string | null
  repeat_account: RepeatMatch[]
}
export type Requirement = {
  type: CheckType
  subject_id: string | null
  label: string
  status: "pending" | "verified" | "rejected"
  notes: string | null
}
export type SellerDocument = { id: string; type: string; label: string; status: string; mime_type: string; uploaded_at: string }
export type PublicContact = { contact: { name?: string; phone?: string; email?: string } | null; website: string | null; msme_number: string | null }
export type Application = {
  seller: {
    id: string
    status: string
    display_name: string
    legal_name: string | null
    business_type: string | null
    city: string | null
    state: string | null
    gstin: string | null
    pan: string | null
    selling_categories: string[]
    sells_other_brands: boolean | null
    grievance_contact: { name?: string; phone?: string; email?: string } | null
    submitted_at: string | null
    review_note: string | null
  }
  owner: { name: string | null; email: string; phone: string | null } | null
  addresses: { type: string; contact_name: string; phone: string; address_1: string; address_2: string | null; landmark: string | null; city: string; state: string; pincode: string }[]
  bank_account: { account_holder: string; account_number: string | null; ifsc: string } | null
  documents: SellerDocument[]
  requirements: Requirement[]
  repeat_account: RepeatMatch[]
  agreements: { version: string; signed_at: string; signed_name: string }[]
  contact_changes: { id: string; before: PublicContact; after: PublicContact; changed_at: string }[]
  can_approve: boolean
  history: { id: string; type: string; subject_id: string | null; status: string; notes: string | null; checked_by_name: string | null; checked_at: string }[]
}

export const PAGE = 20
export const STATUS: Record<string, { label: string; color: "orange" | "blue" | "grey" | "green" | "red" }> = {
  submitted: { label: "New", color: "orange" },
  in_review: { label: "Being checked", color: "blue" },
  needs_changes: { label: "Sent back", color: "grey" },
  approved: { label: "Approved", color: "green" },
  closed: { label: "Closed", color: "red" },
}
const SIGNALS: Record<string, string> = { pan: "PAN", gstin: "GSTIN", bank_account: "bank account", phone: "phone", email: "email", device: "browser" }
export const sharedDetails = (m: RepeatMatch) => m.on.map((s) => SIGNALS[s] ?? s).join(", ")
export const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
export const documentUrl = (sellerId: string, documentId: string) => `/admin/v1/sellers/${sellerId}/documents/${documentId}/file`

export const useApplications = (status: string, offset: number) =>
  useQuery({
    queryKey: ["sbm-seller-applications", status, offset],
    queryFn: () => call<{ sellers: ApplicationRow[]; count: number }>(`/admin/v1/seller-verification?status=${status}&limit=${PAGE}&offset=${offset}`),
  })

// Full GSTIN, PAN and account number: dropped from memory as soon as the page closes.
export const useApplication = (id: string) =>
  useQuery({ queryKey: ["sbm-seller-application", id], gcTime: 0, queryFn: () => call<Application>(`/admin/v1/sellers/${id}/verification`) })

export const useRecordCheck = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: { type: CheckType; subject_id?: string; status: "verified" | "rejected"; notes?: string }) =>
      call(`/admin/v1/sellers/${id}/verification/checks`, { method: "POST", body: JSON.stringify(b) }),
    // On an error too: someone else may have decided it meanwhile.
    onSettled: () => qc.invalidateQueries(),
  })
}

export const useDecide = (id: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: { action: "approve" | "request_changes" | "reject"; note?: string }) =>
      call(`/admin/v1/sellers/${id}/verification/decision`, { method: "POST", body: JSON.stringify(b) }),
    onSettled: () => qc.invalidateQueries(),
  })
}
