/**
 * Which documents a seller must upload (sign-up step 4), from the design's
 * document list: GST certificate, PAN card and cancelled cheque always;
 * brand authorisation if they sell another brand; a cosmetic licence if they
 * sell skin or hair care.
 */
export const DOCUMENT_TYPES = [
  "gst_certificate",
  "pan_card",
  "cancelled_cheque",
  "brand_authorisation",
  "cosmetic_licence",
] as const

export type DocumentType = (typeof DOCUMENT_TYPES)[number]

export const DOCUMENT_LABELS: Record<DocumentType, string> = {
  gst_certificate: "GST certificate",
  pan_card: "PAN card of the business or owner",
  cancelled_cheque: "Cancelled cheque or bank statement",
  brand_authorisation: "Brand authorisation or trademark",
  cosmetic_licence: "Cosmetic manufacturing or import licence",
}

const BEAUTY_CATEGORIES = ["skin-care", "hair-care"]

export function requiredDocuments(profile: {
  selling_categories?: string[] | null
  sells_other_brands?: boolean | null
}): DocumentType[] {
  const required: DocumentType[] = ["gst_certificate", "pan_card", "cancelled_cheque"]
  if (profile.sells_other_brands) required.push("brand_authorisation")
  if ((profile.selling_categories ?? []).some((c) => BEAUTY_CATEGORIES.includes(c))) {
    required.push("cosmetic_licence")
  }
  return required
}
