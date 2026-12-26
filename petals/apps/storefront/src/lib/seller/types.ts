/** Shape of GET /seller/v1/onboarding (docs/api/openapi.json, SellerOnboarding). */
export type Address = {
  contact_name: string
  phone: string
  address_1: string
  address_2: string | null
  landmark: string | null
  city: string
  state: string
  pincode: string
}

export type DocumentStatus = "missing" | "uploaded" | "accepted" | "rejected"

export type Onboarding = {
  /** Has the signed-in user confirmed their email by code (#201) */
  email_verified: boolean | null
  email: string | null
  status: "draft" | "submitted" | "in_review" | "needs_changes" | "approved" | "restricted" | "paused" | "suspended" | "closed"
  editable: boolean
  review_note: string | null
  changes_requested: { type: string; document_type: string | null; label: string; note: string | null }[]
  completed_step: number
  steps: { key: string; number: number; available: boolean; done: boolean }[]
  business: {
    business_type: string
    legal_name: string
    display_name: string
    gstin_last4: string
    pan_last4: string
    city: string
    state: string
  } | null
  pickup_address: Address | null
  registered_address: Address | null
  bank: { account_holder: string; account_last4: string; ifsc: string } | null
  agreement: {
    current_version: string | null
    signed_version: string | null
    signed_at: string | null
    needs_acceptance: boolean
  }
  documents: {
    selling_categories: string[] | null
    sells_other_brands: boolean | null
    grievance_contact: { name: string; phone: string; email: string } | null
    required: { type: string; label: string; status: DocumentStatus; review_note: string | null }[]
  }
}

/** What every seller server action returns. */
export type ActionResult = {
  ok: boolean
  /** Field id → message, shown under the field and in the summary */
  errors?: Record<string, string>
  /** A message for the whole form */
  message?: string
  sessionExpired?: boolean
  onboarding?: Onboarding
}

export type AgreementView = {
  agreement: { version: string; effective_from: string; content: string; content_hash: string } | null
  signed: { version: string; signed_at: string; signed_name: string } | null
  needs_acceptance: boolean
}
