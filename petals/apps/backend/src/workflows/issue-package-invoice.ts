import type { MedusaContainer } from "@medusajs/framework/types"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { issueCreditNote, issuePackageInvoice, type CreditInput } from "../lib/invoicing/issue"

/*
 * GST documents (#90). Issuing is one database transaction (number and
 * document together, src/modules/invoicing/service.ts), so a failure leaves
 * nothing behind; an issued document is final (frozen), so these steps have
 * no compensation. The invoice is issued when the package ships (#91,
 * subscriber package-invoice), and again safely by the issue-missing-invoices
 * job or admin's "Issue invoice now": a second run returns the first.
 */

const issuePackageInvoiceStep = createStep("issue-package-invoice", async (input: { order_id: string }, { container }) => {
  const row = await issuePackageInvoice(container as MedusaContainer, input.order_id)
  return new StepResponse({ id: row.id, number: row.number })
})

export const issuePackageInvoiceWorkflow = createWorkflow("issue-package-invoice", (input: { order_id: string }) => {
  return new WorkflowResponse(issuePackageInvoiceStep(input))
})

const issueCreditNoteStep = createStep("issue-credit-note", async (input: CreditInput, { container }) => {
  const row = await issueCreditNote(container as MedusaContainer, input)
  return new StepResponse({ id: row.id, number: row.number, total: Number(row.total) })
})

/** No route uses this yet: returns and RTO refunds will (#45 follow-up). */
export const issueCreditNoteWorkflow = createWorkflow("issue-credit-note", (input: CreditInput) => {
  return new WorkflowResponse(issueCreditNoteStep(input))
})
