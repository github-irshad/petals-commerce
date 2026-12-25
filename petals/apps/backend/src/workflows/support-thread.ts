import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError } from "@medusajs/framework/utils"
import { emitEventStep } from "@medusajs/medusa/core-flows"
import { SUPPORT_MODULE } from "../modules/support"
import type SupportModuleService from "../modules/support/service"
import { canMove, canReopen, SUPPORT_RULES, type TicketActor, type TicketStatus } from "../lib/support"
import { checkTicketPhotosStep, createTicketStep, storeTicketPhotosStep, SUPPORT_TICKET_CREATED, type CreateTicketInput } from "./support-ticket"

/*
 * Ticket threads (#186): replies from the shopper or our team, "Mark as
 * solved", "No, reopen" and escalation of a problem to the grievance
 * officer. Every move is checked against the allowlist in lib/support.ts
 * (docs/lifecycles.md §12). A shopper can only touch their own ticket:
 * the ticket is looked up by its id AND their customer id, never by its
 * sequential reference.
 */

/** Emitted after a reply (data: ticket_id, message_id, author_type); the "you have a reply" email listens. */
export const SUPPORT_TICKET_REPLIED = "sbm.support_ticket.replied"

type Row = Record<string, any>
const notFound = () => new MedusaError(MedusaError.Types.NOT_FOUND, "Ticket not found.")
const SNAPSHOT = ["status", "acknowledged_at", "resolved_at", "resolved_by", "resolution_note", "reopened_count", "escalated_to_id", "last_message_at"] as const
const snapshot = (t: Row) => Object.fromEntries([["id", t.id], ...SNAPSHOT.map((k) => [k, t[k] ?? (k === "reopened_count" ? 0 : null)])])

/** The ticket, if `customerId` (when given) owns it. */
async function ticketFor(support: SupportModuleService, ticketId: string, customerId: string | null) {
  const [t] = await support.listTickets(customerId ? { id: ticketId, customer_id: customerId } : { id: ticketId }, { take: 1 })
  if (!t) throw notFound()
  return t as unknown as Row
}

// ---------------------------------------------------------------------------
// Replies
// ---------------------------------------------------------------------------

export type ReplyInput = { ticket_id: string; author_type: "shopper" | "team"; author_id: string; body: string; photos_base64?: string[] }

const addReplyStep = createStep(
  "add-reply",
  async (input: ReplyInput, { container }) => {
    const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
    const t = await ticketFor(support, input.ticket_id, input.author_type === "shopper" ? input.author_id : null)
    const from = t.status as TicketStatus
    const who: TicketActor = input.author_type
    if (from === "resolved") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, who === "shopper" ? "This ticket is resolved. Reopen it to reply." : "This ticket is resolved; the shopper can reopen it.")
    if (from === "escalated") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This ticket was passed to the grievance officer. Reply on the grievance instead.")
    // Our reply puts the ticket with the shopper; theirs brings a waiting ticket back to us.
    const to: TicketStatus = who === "team" ? "waiting" : from === "waiting" ? "acknowledged" : from
    if (!canMove(from, to, who)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `A ${from} ticket can't take this reply.`)
    const now = new Date()
    const message = (await support.createTicketMessages({ ticket_id: t.id, author_type: input.author_type, author_id: input.author_id, body: input.body } as never)) as unknown as { id: string }
    await support.updateTickets({ id: t.id, status: to, last_message_at: now, ...(who === "team" && !t.acknowledged_at ? { acknowledged_at: now } : {}) } as never)
    return new StepResponse({ ticket_id: t.id as string, message_id: message.id, status: to }, { message_id: message.id, before: snapshot(t) })
  },
  async (undo, { container }) => {
    if (!undo) return
    const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
    await support.deleteTicketMessages(undo.message_id)
    await support.updateTickets(undo.before as never)
  }
)

/** A reply from the shopper (their own ticket only, with up to 3 photos) or from our team. */
export const replyToTicketWorkflow = createWorkflow("reply-to-ticket", (input: ReplyInput) => {
  const photos = checkTicketPhotosStep(input)
  const reply = addReplyStep(input)
  const store = transform({ reply, photos }, ({ reply, photos }) => ({ ticket_id: reply.ticket_id, message_id: reply.message_id, photos }))
  storeTicketPhotosStep(store)
  const event = transform({ reply, input }, ({ reply, input }) => ({ eventName: SUPPORT_TICKET_REPLIED, data: { ticket_id: reply.ticket_id, message_id: reply.message_id, author_type: input.author_type } }))
  emitEventStep(event)
  return new WorkflowResponse(reply)
})

// ---------------------------------------------------------------------------
// Mark as solved / reopen (shopper)
// ---------------------------------------------------------------------------

export type ShopperMoveInput = { ticket_id: string; customer_id: string; action: "solve" | "reopen" }

const shopperMoveStep = createStep(
  "shopper-move",
  async (input: ShopperMoveInput, { container }) => {
    const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
    const t = await ticketFor(support, input.ticket_id, input.customer_id)
    const from = t.status as TicketStatus
    const now = new Date()
    let update: Record<string, unknown>
    if (input.action === "solve") {
      if (from === "resolved") return new StepResponse({ status: from }, null as Row | null)
      if (!canMove(from, "resolved", "shopper")) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This ticket can't be marked as solved.")
      update = { id: t.id, status: "resolved", resolved_at: now, resolved_by: "shopper" }
    } else {
      if (!canMove(from, "acknowledged", "shopper") || from !== "resolved") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only a resolved ticket can be reopened.")
      if (!canReopen(t as never, now)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Tickets can be reopened for ${SUPPORT_RULES.reopen_days} days after they're resolved. Please report a new problem instead.`)
      update = { id: t.id, status: "acknowledged", resolved_at: null, resolved_by: null, reopened_count: Number(t.reopened_count ?? 0) + 1, last_message_at: now }
    }
    await support.updateTickets(update as never)
    return new StepResponse({ status: update.status as TicketStatus }, snapshot(t))
  },
  async (before, { container }) => {
    if (!before) return
    await (container.resolve(SUPPORT_MODULE) as SupportModuleService).updateTickets(before as never)
  }
)

export const shopperMoveTicketWorkflow = createWorkflow("shopper-move-ticket", (input: ShopperMoveInput) => new WorkflowResponse(shopperMoveStep(input)))

// ---------------------------------------------------------------------------
// Escalate a problem to the grievance officer (shopper)
// ---------------------------------------------------------------------------

export type EscalateInput = {
  ticket_id: string
  customer_id: string
  reason: string
  contact: { name: string | null; email: string | null; phone: string | null }
}

const checkEscalationStep = createStep("check-escalation", async (input: EscalateInput, { container }) => {
  const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
  const t = await ticketFor(support, input.ticket_id, input.customer_id)
  if (t.type !== "problem") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This is already with the grievance officer.")
  if (t.escalated_to_id || !canMove(t.status, "escalated", "shopper")) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This ticket can't be escalated now.")
  const grievance: CreateTicketInput = {
    type: "grievance",
    sales_channel_id: t.sales_channel_id,
    customer_id: input.customer_id,
    contact_name: input.contact.name,
    contact_email: input.contact.email,
    contact_phone: input.contact.phone,
    reply_via: input.contact.email ? "email" : t.reply_via ?? null,
    topic: null,
    order_id: t.order_id ?? null,
    order_number: t.order_number ?? null,
    package_order_id: t.package_order_id ?? null,
    line_item_id: t.line_item_id ?? null,
    // The shopper's own words, plus which ticket it came from (shown only to them and our team).
    description: input.reason,
  }
  return new StepResponse({ problem_id: t.id as string, before: snapshot(t), grievance })
})

const linkEscalationStep = createStep(
  "link-escalation",
  async (input: { problem_id: string; grievance_id: string; before: Row }, { container }) => {
    const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
    const now = new Date()
    await support.updateTickets([
      { id: input.problem_id, status: "escalated", escalated_to_id: input.grievance_id, last_message_at: now },
      { id: input.grievance_id, escalated_from_id: input.problem_id },
    ] as never)
    return new StepResponse({ grievance_id: input.grievance_id }, input.before)
  },
  async (before, { container }) => {
    if (!before) return
    await (container.resolve(SUPPORT_MODULE) as SupportModuleService).updateTickets(before as never)
  }
)

/** Opens a grievance from a problem (48-hour and one-month dates, acknowledgement email as in #47) and links the two. */
export const escalateTicketWorkflow = createWorkflow("escalate-ticket", (input: EscalateInput) => {
  const checked = checkEscalationStep(input)
  const grievanceInput = transform({ checked }, ({ checked }) => checked.grievance)
  const grievance = createTicketStep(grievanceInput)
  const link = transform({ checked, grievance }, ({ checked, grievance }) => ({ problem_id: checked.problem_id, grievance_id: grievance.id, before: checked.before }))
  linkEscalationStep(link)
  const event = transform({ grievance }, ({ grievance }) => ({ eventName: SUPPORT_TICKET_CREATED, data: { id: grievance.id, type: "grievance" } }))
  emitEventStep(event)
  return new WorkflowResponse(grievance)
})
