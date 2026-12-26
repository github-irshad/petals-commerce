import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { emitEventStep } from "@medusajs/medusa/core-flows"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { allVerified, verificationRequirements, type CheckType } from "../lib/seller-verification"
import { refreshDocumentStep } from "./seller-documents"

/**
 * Manual seller verification (board #102). The admin records one check at a
 * time, then approves the seller or asks for changes. Every action adds a
 * seller_check row (the audit trail). Status moves (docs/lifecycles.md §9):
 * submitted → in_review (first check), in_review → needs_changes,
 * approved, or closed when the application is rejected (EC-260). A seller who fixes things resubmits with the agreement step (#103).
 */
const IN_REVIEW = ["submitted", "in_review"]

/** One check or decision at a time for a seller, so two admins can't both decide an application. */
const locked = <T>(container: { resolve: (k: string) => any }, sellerId: string, work: () => Promise<T>): Promise<T> =>
  container.resolve(Modules.LOCKING).execute(`seller-review:${sellerId}`, work, { timeout: 15 })

async function loadForReview(sellers: SellerModuleService, sellerId: string) {
  return sellers.retrieveSeller(sellerId, { relations: ["users", "bank_accounts", "documents", "checks"] })
}

// ---------------------------------------------------------------------------
// Record one check
// ---------------------------------------------------------------------------

export type RecordCheckInput = {
  seller_id: string
  admin_id: string
  type: CheckType
  subject_id?: string | null
  status: "verified" | "rejected"
  notes?: string | null
}

type CheckUndo = {
  check_id: string
  seller: { id: string; status: string }
  document?: { id: string; status: string; review_note: string | null; reviewed_by: string | null; reviewed_at: Date | null }
  user?: { id: string; email_verified_at: Date | null }
}

const recordCheckStep = createStep(
  "record-seller-check",
  async (input: RecordCheckInput, { container }) =>
    locked(container, input.seller_id, async () => {
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const seller = await loadForReview(sellers, input.seller_id)
      if (!IN_REVIEW.includes(seller.status)) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Checks can be recorded only for submitted applications (this one is ${seller.status}).`)
      }
      const reqs = verificationRequirements(seller as never)
      const req =
        input.type === "document"
          ? reqs.find((r) => r.type === "document" && !!r.subject_id && r.subject_id === input.subject_id)
          : reqs.find((r) => r.type === input.type)
      if (!req) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "That document isn't one of this seller's current required documents.")
      }
      if (req.type !== "identity_call" && !req.subject_id) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `There is nothing to check yet for "${req.label}".`)
      }
      const now = new Date()
      const undo: Omit<CheckUndo, "check_id"> = { seller: { id: seller.id, status: seller.status } }

      if (req.type === "document") {
        const doc = (seller.documents ?? []).find((d) => d?.id === req.subject_id)!
        undo.document = { id: doc.id, status: doc.status, review_note: doc.review_note, reviewed_by: doc.reviewed_by, reviewed_at: doc.reviewed_at }
        await sellers.updateSellerDocuments({
          id: doc.id,
          status: input.status === "verified" ? "accepted" : "rejected",
          review_note: input.notes ?? null,
          reviewed_by: input.admin_id,
          reviewed_at: now,
        })
      }
      if (req.type === "email") {
        const user = (seller.users ?? []).find((u) => u?.id === req.subject_id)!
        undo.user = { id: user.id, email_verified_at: user.email_verified_at }
        await sellers.updateSellerUsers({ id: user.id, email_verified_at: input.status === "verified" ? now : null })
      }
      if (seller.status === "submitted") await sellers.updateSellers({ id: seller.id, status: "in_review" })

      const check = await sellers.createSellerChecks({
        seller_id: seller.id,
        type: req.type,
        subject_id: req.subject_id,
        status: input.status,
        method: "manual",
        notes: input.notes ?? null,
        checked_by: input.admin_id,
        checked_at: now,
      })
      return new StepResponse(check, { ...undo, check_id: check.id } as CheckUndo)
    }),
  async (undo: CheckUndo | undefined, { container }) => {
    if (!undo) return
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    await sellers.deleteSellerChecks(undo.check_id)
    if (undo.document) await sellers.updateSellerDocuments(undo.document as never)
    if (undo.user) await sellers.updateSellerUsers(undo.user)
    await sellers.updateSellers(undo.seller as never)
  }
)

export const recordSellerCheckWorkflow = createWorkflow("record-seller-check", (input: RecordCheckInput) => {
  return new WorkflowResponse(recordCheckStep(input))
})

// ---------------------------------------------------------------------------
// Approve, ask for changes or reject
// ---------------------------------------------------------------------------

export type DecisionInput = {
  seller_id: string
  admin_id: string
  action: "approve" | "request_changes" | "reject"
  note?: string | null
}

/** What each decision does to the seller, and how the check row records it. */
const DECISIONS = {
  approve: { seller: "approved", check: "approved" },
  request_changes: { seller: "needs_changes", check: "changes_requested" },
  reject: { seller: "closed", check: "rejected" },
} as const

type DecisionUndo = {
  check_id: string
  seller: { id: string; status: string; approved_at: Date | null; approved_by: string | null; review_note: string | null }
}

const decisionStep = createStep(
  "decide-seller-application",
  async (input: DecisionInput, { container }) =>
    locked(container, input.seller_id, async () => {
      const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
      const seller = await loadForReview(sellers, input.seller_id)
      if (!IN_REVIEW.includes(seller.status)) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Only submitted applications can be decided (this one is ${seller.status}).`)
      }
      const reqs = verificationRequirements(seller as never)
      if (input.action === "approve" && !allVerified(reqs)) {
        const open = reqs.filter((r) => r.status !== "verified").map((r) => r.label)
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Every check must be verified first. Still open: ${open.join(", ")}.`)
      }
      const now = new Date()
      const outcome = DECISIONS[input.action]
      const before = {
        id: seller.id,
        status: seller.status,
        approved_at: seller.approved_at,
        approved_by: seller.approved_by,
        review_note: seller.review_note,
      }
      await sellers.updateSellers(
        input.action === "approve"
          ? { id: seller.id, status: outcome.seller, approved_at: now, approved_by: input.admin_id, review_note: null }
          : { id: seller.id, status: outcome.seller, review_note: input.note ?? null }
      )
      const check = await sellers.createSellerChecks({
        seller_id: seller.id,
        type: "decision",
        subject_id: null,
        status: outcome.check,
        method: "manual",
        notes: input.note ?? null,
        checked_by: input.admin_id,
        checked_at: now,
      })
      // Rejected documents must be uploaded again before step 4 counts as done.
      if (input.action === "request_changes") await refreshDocumentStep(sellers, seller.id)
      return new StepResponse(
        { status: outcome.seller, check_id: check.id },
        { check_id: check.id, seller: before } as DecisionUndo
      )
    }),
  async (undo: DecisionUndo | undefined, { container }) => {
    if (!undo) return
    const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
    await sellers.deleteSellerChecks(undo.check_id)
    await sellers.updateSellers(undo.seller as never)
  }
)

export const decideSellerApplicationWorkflow = createWorkflow("decide-seller-application", (input: DecisionInput) => {
  const result = decisionStep(input)
  // Seller notifications listen for this (#106).
  const event = transform({ input, result }, ({ input, result }) => ({
    eventName: "seller.application_decided",
    data: { seller_id: input.seller_id, status: result.status, check_id: result.check_id, note: input.note ?? null },
  }))
  emitEventStep(event)
  return new WorkflowResponse(result)
})
