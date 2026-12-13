import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { emitEventStep } from "@medusajs/medusa/core-flows"
import { MedusaError } from "@medusajs/framework/utils"
import { POLICY_MODULE } from "../modules/policy"
import type PolicyModuleService from "../modules/policy/service"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { getOnboardingSummary } from "../lib/seller-onboarding"

/**
 * Accept the seller agreement (board #103). During sign-up this is step 5
 * and also sends the application for review (draft or needs_changes →
 * submitted, lifecycles §9). Later, an approved seller accepts a new version
 * the same way. Only the owner can sign, and only the version in force.
 */
export type AcceptAgreementInput = {
  seller_id: string
  seller_user_id: string
  role: "owner" | "staff"
  version: string
  signed_name: string
  ip?: string | null
  user_agent?: string | null
}

type Undo = { agreement_id: string; seller: { id: string; status: string; submitted_at: Date | null } | null }

const acceptStep = createStep("accept-seller-agreement", async (input: AcceptAgreementInput, { container }) => {
  if (input.role !== "owner") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Only the account owner can sign the seller agreement.")
  }
  const policies: PolicyModuleService = container.resolve(POLICY_MODULE)
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const current = await policies.currentVersion("seller_agreement")
  if (!current) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The seller agreement isn't published yet.")
  if (current.version !== input.version) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The agreement has changed since you opened it. Please read the new version.")
  }
  const user = await sellers.retrieveSellerUser(input.seller_user_id)
  const seller = await sellers.retrieveSeller(input.seller_id)

  const submitting = ["draft", "needs_changes"].includes(seller.status)
  if (submitting) {
    // Steps 1–4 must be finished before the application goes for review.
    const summary = await getOnboardingSummary(container, seller.id, user.id)
    const open = summary.steps.filter((s) => s.key !== "agreement" && !s.done).map((s) => s.key.replace("_", " "))
    if (open.length) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Finish these steps first: ${open.join(", ")}.`)
    }
  }

  const [already] = await sellers.listSellerAgreements({ seller_id: seller.id, version: current.version }, { select: ["id"] })
  if (already && !submitting) {
    return new StepResponse({ version: current.version, submitted: false }, { agreement_id: "", seller: null } as Undo)
  }
  const now = new Date()
  const agreement = already ?? (await sellers.createSellerAgreements({
    seller_id: seller.id,
    version: current.version,
    policy_version_id: current.id,
    content_hash: current.content_hash,
    signed_at: now,
    signed_by: user.id,
    signed_name: input.signed_name.trim(),
    ip: input.ip ?? null,
    user_agent: input.user_agent ? input.user_agent.slice(0, 300) : null,
  }).catch((e: Error) => {
    // A parallel request signed the same version first (unique index).
    if (/unique|duplicate/i.test(e.message)) {
      throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, "You've already accepted this version.")
    }
    throw e
  }))
  let before: Undo["seller"] = null
  if (submitting) {
    before = { id: seller.id, status: seller.status, submitted_at: seller.submitted_at }
    await sellers.updateSellers({ id: seller.id, status: "submitted", submitted_at: now, onboarding_step: 5 })
  }
  return new StepResponse(
    { version: current.version, submitted: submitting },
    { agreement_id: already ? "" : agreement.id, seller: before } as Undo
  )
}, async (undo: Undo | undefined, { container }) => {
  if (!undo) return
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  if (undo.agreement_id) await sellers.deleteSellerAgreements(undo.agreement_id)
  if (undo.seller) await sellers.updateSellers(undo.seller as never)
})

export const acceptSellerAgreementWorkflow = createWorkflow("accept-seller-agreement", (input: AcceptAgreementInput) => {
  const result = acceptStep(input)
  // The ops team hears about new applications through this (notifications later).
  const event = transform({ input, result }, ({ input, result }) => ({
    eventName: result.submitted ? "seller.application_submitted" : "seller.agreement_accepted",
    data: { seller_id: input.seller_id, version: result.version },
  }))
  emitEventStep(event)
  return new WorkflowResponse(result)
})
