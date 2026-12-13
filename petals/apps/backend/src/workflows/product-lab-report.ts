import { createHash, randomUUID } from "node:crypto"
import { createStep, createWorkflow, StepResponse, transform, when, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { CURATION_MODULE } from "../modules/curation"
import type CurationModuleService from "../modules/curation/service"
import { detectDocument } from "../lib/document-files"
import { getPrivateStorage } from "../lib/private-storage"
import { encryptFile } from "../lib/sensitive-data"
import { loadLabReportState, type LabReportFieldsType } from "../lib/lab-report"
import { assertSellerOwnsProduct } from "./seller-product"
import { moveListingWorkflow } from "./product-listing"

/**
 * Save a product's lab test report (board #85). The PDF is checked by its
 * bytes (no scripts, attachments or encryption), encrypted and stored
 * privately under a generated key. Sellers: only their own products,
 * locked while under review, and a change to a live product sends it back
 * to review. Admins: any product.
 */
export type SaveLabReportInput = {
  product_id: string
  fields: LabReportFieldsType
  // Optional when only the details change; required the first time.
  file_base64?: string
  seller_id?: string
  actor: string
  actor_type: "seller" | "admin"
}

const checkStep = createStep("check-lab-report", async (input: SaveLabReportInput, { container }) => {
  if (input.seller_id) await assertSellerOwnsProduct(container, input.seller_id, input.product_id)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product", fields: ["listing.status"], filters: { id: input.product_id } })
  const state = await loadLabReportState(container as never, input.product_id)
  if (!state.exists) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  const status = (data[0] as { listing?: { status?: string } | null } | undefined)?.listing?.status
  if (input.actor_type === "seller" && status === "pending") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This product is waiting for review. Take it off review to change its lab report.")
  }
  if (!state.report && !input.file_base64) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Attach the lab report PDF.")
  }
  return new StepResponse({ live: status === "live", existing: state.report })
})

const storeFileStep = createStep(
  "store-lab-report-file",
  async (input: SaveLabReportInput) => {
    if (!input.file_base64) return new StepResponse(null)
    const file = Buffer.from(input.file_base64, "base64")
    if (detectDocument(file).mime !== "application/pdf") {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Upload the lab report as a PDF.")
    }
    const key = `products/${input.product_id}/lab-report/${randomUUID()}.pdf.enc`
    await getPrivateStorage().put(key, encryptFile(file, key), "application/octet-stream")
    return new StepResponse({ key, size: file.length, sha256: createHash("sha256").update(file).digest("hex") }, key)
  },
  async (key) => {
    if (key) await getPrivateStorage().delete(key)
  }
)

type Stored = { key: string; size: number; sha256: string } | null
type Undo = { id: string; before: Record<string, unknown> | null }

const recordStep = createStep(
  "record-lab-report",
  async ({ input, checked, stored }: { input: SaveLabReportInput; checked: { existing: { id: string } | null }; stored: Stored }, { container }) => {
    const curation: CurationModuleService = container.resolve(CURATION_MODULE)
    const file = stored ? { file_key: stored.key, file_size: stored.size, file_sha256: stored.sha256 } : {}
    const existing = checked.existing as (Record<string, unknown> & { id: string; file_key: string }) | null
    if (existing) {
      const { id, created_at: _c, updated_at: _u, deleted_at: _d, ...before } = existing
      await curation.updateProductLabReports({ id, ...input.fields, ...file } as never)
      return new StepResponse({ replaced_key: stored ? existing.file_key : null }, { id, before } as Undo)
    }
    const created = await curation.createProductLabReports({ ...input.fields, ...file } as never)
    await container.resolve(ContainerRegistrationKeys.LINK).create({
      [Modules.PRODUCT]: { product_id: input.product_id },
      [CURATION_MODULE]: { product_lab_report_id: created.id },
    })
    return new StepResponse({ replaced_key: null as string | null }, { id: created.id, before: null } as Undo)
  },
  async (undo: Undo | undefined, { container }) => {
    if (!undo) return
    const curation: CurationModuleService = container.resolve(CURATION_MODULE)
    if (undo.before) await curation.updateProductLabReports({ id: undo.id, ...undo.before } as never)
    else {
      await container.resolve(ContainerRegistrationKeys.LINK).dismiss({ [CURATION_MODULE]: { product_lab_report_id: undo.id } } as never).catch(() => undefined)
      await curation.deleteProductLabReports(undo.id)
    }
  }
)

export const saveProductLabReportWorkflow = createWorkflow("save-product-lab-report", (input: SaveLabReportInput) => {
  const checked = checkStep(input)
  const stored = storeFileStep(input)
  const recorded = recordStep({ input, checked, stored })
  when({ input, checked }, ({ input, checked }) => input.actor_type === "seller" && checked.live).then(() => {
    moveListingWorkflow.runAsStep({
      input: transform(input, (i) => ({
        product_id: i.product_id,
        move: "edited" as const,
        actor: i.actor,
        actor_type: "seller" as const,
        reason: "The seller changed the product's lab report.",
      })),
    })
  })
  return new WorkflowResponse(
    transform({ input, checked, recorded }, ({ input, checked, recorded }) => ({
      back_to_review: input.actor_type === "seller" && checked.live,
      replaced_key: recorded.replaced_key,
    }))
  )
})
