import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { MedusaError } from "@medusajs/framework/utils"
import { createHash, randomUUID } from "node:crypto"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { detectDocument, reencodeDocument } from "../lib/document-files"
import { getPrivateStorage } from "../lib/private-storage"
import { encryptFile } from "../lib/sensitive-data"
import { requiredDocuments, type DocumentType } from "../lib/seller-documents"

const EDITABLE = ["draft", "needs_changes"]

async function assertEditable(sellers: SellerModuleService, sellerId: string) {
  const seller = await sellers.retrieveSeller(sellerId)
  if (!EDITABLE.includes(seller.status)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Your application is under review. Contact support to change these details."
    )
  }
  return seller
}

/** Step 4 is done when the profile is saved and every required document is uploaded. */
export async function refreshDocumentStep(sellers: SellerModuleService, sellerId: string) {
  const seller = await sellers.retrieveSeller(sellerId, { relations: ["documents"] })
  const profileSet = Array.isArray(seller.selling_categories) && seller.sells_other_brands !== null && !!seller.grievance_contact
  const live = new Set(
    (seller.documents ?? []).filter((d) => d && d.status !== "replaced" && d.status !== "rejected").map((d) => d!.type)
  )
  const complete =
    profileSet &&
    requiredDocuments({
      selling_categories: seller.selling_categories as string[] | null,
      sells_other_brands: seller.sells_other_brands,
    }).every((t) => live.has(t))
  const step = seller.onboarding_step ?? 0
  if (complete && step === 3) await sellers.updateSellers({ id: sellerId, onboarding_step: 4 })
  if (!complete && step >= 4) await sellers.updateSellers({ id: sellerId, onboarding_step: 3 })
}

// ---------------------------------------------------------------------------
// Profile: what they sell + grievance contact
// ---------------------------------------------------------------------------

export type DocumentProfileInput = {
  seller_id: string
  selling_categories: string[]
  sells_other_brands: boolean
  grievance_contact: { name: string; phone: string; email: string }
}

const saveProfileStep = createStep(
  "save-seller-document-profile",
  async (input: DocumentProfileInput, { container }) => {
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    const before = await assertEditable(sellers, input.seller_id)
    await sellers.updateSellers({
      id: input.seller_id,
      selling_categories: input.selling_categories as unknown as Record<string, unknown>,
      sells_other_brands: input.sells_other_brands,
      grievance_contact: input.grievance_contact,
    })
    await refreshDocumentStep(sellers, input.seller_id)
    return new StepResponse(null, {
      id: input.seller_id,
      selling_categories: before.selling_categories,
      sells_other_brands: before.sells_other_brands,
      grievance_contact: before.grievance_contact,
      onboarding_step: before.onboarding_step,
    })
  },
  async (previous, { container }) => {
    if (!previous) return
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    await sellers.updateSellers(previous)
  }
)

export const saveSellerDocumentProfileWorkflow = createWorkflow(
  "save-seller-document-profile",
  (input: DocumentProfileInput) => new WorkflowResponse(saveProfileStep(input))
)

// ---------------------------------------------------------------------------
// Upload: check bytes → encrypt → private bucket → record (replaces old one)
// ---------------------------------------------------------------------------

// File bytes travel as base64: workflow inputs must be plain JSON.
export type UploadDocumentInput = { seller_id: string; type: DocumentType; file_base64: string }

const storeFileStep = createStep(
  "store-seller-document-file",
  async (input: UploadDocumentInput, { container }) => {
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    await assertEditable(sellers, input.seller_id)
    const upload = Buffer.from(input.file_base64, "base64")
    const kind = detectDocument(upload)
    // Photos are re-encoded: only the picture is kept, never the original bytes.
    const file = await reencodeDocument(upload, kind)
    // Generated key: the uploaded file name is never used.
    const key = `sellers/${input.seller_id}/documents/${input.type}/${randomUUID()}.${kind.ext}.enc`
    await getPrivateStorage().put(key, encryptFile(file, key), "application/octet-stream")
    return new StepResponse(
      {
        key,
        mime: kind.mime,
        size: file.length,
        sha256: createHash("sha256").update(file).digest("hex"),
      },
      key
    )
  },
  async (key) => {
    if (key) await getPrivateStorage().delete(key)
  }
)

const recordDocumentStep = createStep(
  "record-seller-document",
  async (
    input: { seller_id: string; type: DocumentType; key: string; mime: string; size: number; sha256: string },
    { container }
  ) => {
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    const previous = await sellers.listSellerDocuments({
      seller_id: input.seller_id,
      type: input.type,
      status: ["uploaded", "accepted", "rejected"],
    })
    if (previous.length) {
      await sellers.updateSellerDocuments(previous.map((d) => ({ id: d.id, status: "replaced" as const })))
    }
    const doc = await sellers.createSellerDocuments({
      seller_id: input.seller_id,
      type: input.type,
      file_key: input.key,
      mime_type: input.mime,
      size_bytes: input.size,
      sha256: input.sha256,
      status: "uploaded",
    })
    await refreshDocumentStep(sellers, input.seller_id)
    return new StepResponse(doc, { created: doc.id, restored: previous.map((d) => ({ id: d.id, status: d.status })) })
  },
  async (data, { container }) => {
    if (!data) return
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    await sellers.deleteSellerDocuments(data.created)
    if (data.restored.length) await sellers.updateSellerDocuments(data.restored)
  }
)

export const uploadSellerDocumentWorkflow = createWorkflow(
  "upload-seller-document",
  (input: UploadDocumentInput) => {
    const stored = storeFileStep(input)
    const doc = recordDocumentStep({
      seller_id: input.seller_id,
      type: input.type,
      key: stored.key,
      mime: stored.mime,
      size: stored.size,
      sha256: stored.sha256,
    })
    return new WorkflowResponse(doc)
  }
)
