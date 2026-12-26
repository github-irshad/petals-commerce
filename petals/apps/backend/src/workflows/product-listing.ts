import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { emitEventStep, updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { PRODUCT_APPROVAL_MODULE } from "../modules/product-approval"
import type ProductApprovalModuleService from "../modules/product-approval/service"
import SellerProductLink from "../links/seller-product"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { BASE_PRICE_FIELDS, PRODUCT_STATUS, planMove, priceSnapshot, type ListingMove, type ListingStatus } from "../lib/listing"
import { declarationProblems, loadDeclarationState } from "../lib/declaration"
import { assertCanAddProducts } from "../lib/seller-health/access"
import { loadLabReportState } from "../lib/lab-report"
import { getAttributeSetForProduct, getProductAttributeValues } from "../lib/attributes"

/**
 * Moves a product's listing (board #104, lifecycles §10), records who did it
 * in listing_review, and sets the Medusa product status to match so the
 * Store API shows live products only.
 */
export type MoveListingInput = {
  product_id: string
  move: ListingMove
  actor: string
  actor_type: "admin" | "seller" | "system"
  reason?: string | null
  /** When a seller acts: the product must be theirs (else 404). */
  seller_id?: string
}

type ListingRow = {
  id: string
  status: ListingStatus
  submitted_at: Date | null
  reviewed_at: Date | null
  reviewed_by: string | null
  sent_back_reason: string | null
  approved_price_snapshot: Record<string, Record<string, number>> | null
}

/** Finds (or creates, as a draft) the product's listing. */
export async function ensureListing(container: { resolve: (k: string) => any }, productId: string): Promise<ListingRow> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "listing.*"],
    filters: { id: productId },
  })
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
  if (data[0].listing) return data[0].listing as ListingRow
  const approval: ProductApprovalModuleService = container.resolve(PRODUCT_APPROVAL_MODULE)
  const listing = await approval.createListings({ status: "draft" })
  await container.resolve(ContainerRegistrationKeys.LINK).create({
    [Modules.PRODUCT]: { product_id: productId },
    [PRODUCT_APPROVAL_MODULE]: { listing_id: listing.id },
  })
  return listing as unknown as ListingRow
}

const moveListingStep = createStep(
  "move-product-listing",
  async (input: MoveListingInput, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    if (input.seller_id) {
      const { data } = await query.graph({
        entity: SellerProductLink.entryPoint,
        fields: ["product_id"],
        filters: { seller_id: input.seller_id, product_id: input.product_id },
      })
      if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found.")
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const seller = await sellers.retrieveSeller(input.seller_id, { select: ["status"] })
      if (input.move === "submit") assertCanAddProducts(seller.status)
      if (input.move === "submit" && seller.status !== "approved") {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Your seller account must be approved before products can go for review.")
      }
      if (input.move === "submit" && (await sellers.listSellerChanges({ seller_id: input.seller_id, kind: "close", status: "pending" }, { select: ["id"], take: 1 })).length) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You asked to close your account. Cancel that in Settings to sell again.")
      }
    }
    if (input.move === "send_back" && !input.reason?.trim()) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say why, so the seller can fix it.")
    }
    const listing = await ensureListing(container, input.product_id)
    const rule = planMove(listing.status, input.move)
    // Legal Metrology (#29): no review and no going live without the label details.
    if (input.move === "submit" || input.move === "approve") {
      const { declaration, variants } = await loadDeclarationState(container, input.product_id)
      const problems = declarationProblems(declaration, variants)
      if (problems.length) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Legal details missing: ${problems.join(" ")}`)
      }
      // Skin and hair care (#85): a lab test report before review.
      const lab = await loadLabReportState(container as never, input.product_id)
      if (lab.required && !lab.report) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Add the lab test report (lab, NABL certificate, report date, batch and the PDF) before review.")
      }
      // The category's required details (fabric, skin type…, #109). Sizes and colours are variants, not values.
      const set = await getAttributeSetForProduct(container as never, input.product_id)
      if (set) {
        const have = new Set((await getProductAttributeValues(container as never, input.product_id, set)).map((v) => v.code))
        const missing = set.attributes.filter((a) => a.is_required && !a.is_variant_axis && !have.has(a.code)).map((a) => a.label.toLowerCase())
        if (missing.length) {
          throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Add the product's ${missing.join(", ")} before review.`)
        }
      }
    }
    const now = new Date()
    const approval: ProductApprovalModuleService = container.resolve(PRODUCT_APPROVAL_MODULE)

    const update: Record<string, unknown> = { id: listing.id, status: rule.to }
    if (input.move === "submit") Object.assign(update, { submitted_at: now, sent_back_reason: null })
    if (input.move === "approve" || input.move === "send_back") Object.assign(update, { reviewed_at: now, reviewed_by: input.actor })
    if (input.move === "send_back") update.sent_back_reason = input.reason!.trim()
    if (input.move === "approve") {
      const { data } = await query.graph({
        entity: "product",
        fields: ["variants.id", ...BASE_PRICE_FIELDS],
        filters: { id: input.product_id },
      })
      update.approved_price_snapshot = priceSnapshot(data[0]?.variants)
    }
    await approval.updateListings(update as never)
    const review = await approval.createListingReviews({
      listing_id: listing.id,
      decision: rule.decision,
      reason: input.reason?.trim() || null,
      actor: input.actor,
      actor_type: input.actor_type,
      at: now,
    })
    return new StepResponse({ listing_id: listing.id, status: rule.to, review_id: review.id }, { before: listing, review_id: review.id })
  },
  async (undo, { container }) => {
    if (!undo) return
    const approval: ProductApprovalModuleService = container.resolve(PRODUCT_APPROVAL_MODULE)
    await approval.deleteListingReviews(undo.review_id)
    const { id, status, submitted_at, reviewed_at, reviewed_by, sent_back_reason, approved_price_snapshot } = undo.before
    await approval.updateListings({ id, status, submitted_at, reviewed_at, reviewed_by, sent_back_reason, approved_price_snapshot } as never)
  }
)

export const moveListingWorkflow = createWorkflow("move-product-listing", (input: MoveListingInput) => {
  const moved = moveListingStep(input)
  const productUpdate = transform({ input, moved }, ({ input, moved }) => ({
    selector: { id: input.product_id },
    update: { status: PRODUCT_STATUS[moved.status] },
  }))
  updateProductsWorkflow.runAsStep({ input: productUpdate })
  // Seller notifications and other side effects listen for this (#106).
  const event = transform({ input, moved }, ({ input, moved }) => ({
    eventName: "listing.moved",
    data: { product_id: input.product_id, move: input.move, status: moved.status, review_id: moved.review_id, reason: input.reason ?? null },
  }))
  emitEventStep(event)
  return new WorkflowResponse(moved)
})
