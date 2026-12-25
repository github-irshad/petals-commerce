import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { ORDER_GROUP_MODULE } from "../modules/order-group"
import type OrderGroupModuleService from "../modules/order-group/service"
import { groupNumber } from "./order-group/number"
import { SUPPORT_MODULE } from "../modules/support"
import type SupportModuleService from "../modules/support/service"
import { getPrivateStorage } from "./private-storage"

/*
 * Support tickets (Sprint 5): grievances (#47) and reported problems (#185)
 * share one model (src/modules/support). Rules here; storage and side effects
 * in workflows/support-ticket.ts.
 *
 * - Grievance (Consumer Protection (E-Commerce) Rules 2020, rule 4(5)):
 *   acknowledged within 48 hours, resolved within one month of receipt.
 *   Anyone can file one (signed in or not); the automatic acknowledgement
 *   email goes to the address given and repeats nothing they typed.
 * - Problem: signed-in shoppers only, about their own order if any.
 * - References (GRV-1001, T-1001) are sequential: they are shown, never
 *   used to look a ticket up without the owner check.
 */

export type TicketType = "grievance" | "problem"
export type TicketStatus = "new" | "acknowledged" | "waiting" | "resolved" | "escalated"

export const PROBLEM_TOPICS = ["delivery", "damaged_or_wrong", "return_or_refund", "payment", "account", "other"] as const
export type ProblemTopic = (typeof PROBLEM_TOPICS)[number]
export const TOPIC_LABEL: Record<ProblemTopic, string> = {
  delivery: "Delivery",
  damaged_or_wrong: "Damaged or wrong item",
  return_or_refund: "Return or refund",
  payment: "Payment",
  account: "Account",
  other: "Something else",
}
export const REPLY_VIA = ["sms", "whatsapp", "email"] as const

export const ACKNOWLEDGE_HOURS = 48
export const MAX_TICKET_PHOTOS = 3

/** GRV-1001 for a grievance, T-1001 for a problem (one shared sequence). */
export const ticketReference = (type: TicketType, displayId: number) => `${type === "grievance" ? "GRV" : "T"}-${1000 + Number(displayId)}`

/** One calendar month later (31 Jan → 28/29 Feb), same time of day. */
export function addOneMonth(from: Date): Date {
  const d = new Date(from.getTime())
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + 1)
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, last))
  return d
}

/** Due dates fixed when the ticket is filed. */
export function dueDates(filedAt: Date) {
  return { acknowledge_by: new Date(filedAt.getTime() + ACKNOWLEDGE_HOURS * 3_600_000), resolve_by: addOneMonth(filedAt) }
}

/** Ticket rules in one place (#186). */
export const SUPPORT_RULES = {
  // A shopper can reopen a resolved ticket for this many days after it was resolved
  reopen_days: 7,
  // Photos on one reply
  max_reply_photos: 3,
} as const

export type TicketActor = "system" | "team" | "shopper"

/**
 * Allowed status moves (docs/lifecycles.md §12), by who makes them.
 * Anything not listed is refused. Escalation is for problems only, and
 * reopening only within SUPPORT_RULES.reopen_days of being resolved (both
 * checked where they happen).
 */
const MOVES: { from: TicketStatus[]; to: TicketStatus; who: TicketActor[] }[] = [
  { from: ["new"], to: "acknowledged", who: ["system", "team"] },
  // Our team replied: waiting for the shopper
  { from: ["new", "acknowledged"], to: "waiting", who: ["team"] },
  // The shopper replied
  { from: ["waiting"], to: "acknowledged", who: ["shopper"] },
  // Resolved by the team (note required) or "Mark as solved" by the shopper
  { from: ["new", "acknowledged", "waiting"], to: "resolved", who: ["team", "shopper"] },
  // "No, reopen" by the shopper
  { from: ["resolved"], to: "acknowledged", who: ["shopper"] },
  // A problem passed to the grievance officer
  { from: ["new", "acknowledged", "waiting"], to: "escalated", who: ["shopper"] },
]
export const canMove = (from: TicketStatus, to: TicketStatus, who: TicketActor = "team") =>
  from === to || MOVES.some((m) => m.to === to && m.from.includes(from) && m.who.includes(who))

/** Whether a resolved ticket can still be reopened by the shopper. */
export const canReopen = (t: { status: string; resolved_at?: Date | string | null }, now = new Date()) =>
  t.status === "resolved" && !!t.resolved_at && now.getTime() - new Date(t.resolved_at).getTime() <= SUPPORT_RULES.reopen_days * 86_400_000

// Free text: trimmed, control characters removed. It is always shown as text
// (React escapes it; emails never repeat it), never as HTML.
const text = (min: number, max: number) =>
  z
    .string()
    .transform((v) => v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim())
    .pipe(z.string().min(min, min > 1 ? `Use at least ${min} characters.` : "Required.").max(max, `Use at most ${max} characters.`))
const name = text(2, 120).refine((v) => !/[<>]/.test(v) && !/https?:|www\./i.test(v), "Use your name only.")
const ORDER_ID = z.string().regex(/^order_[A-Za-z0-9]{1,60}$/, "Choose one of your orders.")
const LINE_ID = z.string().regex(/^ordli_[A-Za-z0-9]{1,60}$/, "Choose an item from this order.")
// Indian mobile, 10 digits (a +91 or 0 in front is dropped).
const mobile = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, "").replace(/^(\+91|0)/, ""))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, "Enter a 10-digit mobile number."))

export const CreateGrievance = z
  .object({
    name,
    email: z.email("Enter an email like name@example.com.").max(254),
    phone: mobile.optional(),
    order_id: ORDER_ID.optional(),
    description: text(20, 2000),
  })
  .strict()
export type CreateGrievanceType = z.infer<typeof CreateGrievance>

/** The text fields of a problem report (#185); photos arrive as multipart files. */
export const CreateProblem = z
  .object({
    topic: z.enum(PROBLEM_TOPICS, "Pick what it's about."),
    order_id: ORDER_ID.optional(),
    package_order_id: ORDER_ID.optional(),
    line_item_id: LINE_ID.optional(),
    description: text(20, 2000),
    reply_via: z.enum(REPLY_VIA, "Choose how we should reply."),
  })
  .strict()
  .superRefine((b, ctx) => {
    if ((b.package_order_id || b.line_item_id) && !b.order_id) ctx.addIssue({ code: "custom", path: ["order_id"], message: "Choose the order first." })
    if (b.line_item_id && !b.package_order_id) ctx.addIssue({ code: "custom", path: ["package_order_id"], message: "Choose the package first." })
  })
export type CreateProblemType = z.infer<typeof CreateProblem>

export const AdminTicketsQuery = z
  .object({
    type: z.enum(["grievance", "problem"]).optional(),
    // "open" is new, acknowledged or waiting
    status: z.enum(["open", "new", "acknowledged", "waiting", "resolved", "escalated"]).optional(),
    // Open tickets past a due date
    overdue: z.enum(["true", "false"]).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
export type AdminTicketsQueryType = z.infer<typeof AdminTicketsQuery>

export const AdminUpdateTicket = z
  .object({
    status: z.enum(["new", "acknowledged", "resolved"]).optional(),
    resolution_note: text(5, 2000).optional(),
    admin_note: text(1, 2000).nullable().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, "Nothing to change.")
export type AdminUpdateTicketType = z.infer<typeof AdminUpdateTicket>

/** My tickets (#186): the shopper's own, newest activity first. */
export const MyTicketsQuery = z
  .object({
    // Only tickets about this order of theirs (the order page, #93)
    order_id: ORDER_ID.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()
export type MyTicketsQueryType = z.infer<typeof MyTicketsQuery>

/** A shopper's reply (#186); photos arrive as multipart files. */
export const ShopperReply = z.object({ body: text(2, 2000) }).strict()
export type ShopperReplyType = z.infer<typeof ShopperReply>

/** Escalate a problem to the grievance officer (#186): why it isn't sorted. */
export const EscalateTicket = z.object({ reason: text(20, 2000) }).strict()
export type EscalateTicketType = z.infer<typeof EscalateTicket>

/** Our team's reply (#186). */
export const AdminReply = z.object({ body: text(2, 4000) }).strict()
export type AdminReplyType = z.infer<typeof AdminReply>

/** Bring the seller in (#93); the package only when the ticket has none and its order has several. */
export const AdminAskSeller = z.object({ package_order_id: ORDER_ID.optional() }).strict()
export type AdminAskSellerType = z.infer<typeof AdminAskSeller>

/** The seller's answer as our team recorded it (#93); optionally passed on to the shopper as our reply. */
export const AdminSellerAnswer = z.object({ answer: text(2, 4000), share_with_shopper: z.boolean().default(false) }).strict()
export type AdminSellerAnswerType = z.infer<typeof AdminSellerAnswer>

export type OrderLink = { order_id: string; order_number: string; package_order_id: string | null; line_item_id: string | null }

/**
 * The shopper's own order, package and item, or a 404 (CLAUDE.md: every
 * lookup checks ownership; order numbers are sequential). `orderId` is the
 * order Medusa placed from the bag, as in GET /store/v1/orders.
 */
export async function ownOrderLink(
  container: MedusaContainer,
  customerId: string | null | undefined,
  ref: { order_id?: string; package_order_id?: string; line_item_id?: string }
): Promise<OrderLink | null> {
  if (!ref.order_id) return null
  const notFound = () => new MedusaError(MedusaError.Types.NOT_FOUND, "We couldn't find that order in your account.")
  if (!customerId) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Sign in to link one of your orders.")
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const [group] = await groups.listOrderGroups({ checkout_order_id: ref.order_id, customer_id: customerId }, { relations: ["allocations"], take: 1 })
  if (!group) throw notFound()
  const packages = group.allocations.map((a) => a.order_id)
  if (ref.package_order_id && !packages.includes(ref.package_order_id)) throw notFound()
  if (ref.line_item_id) {
    const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "items.id"], filters: { id: ref.package_order_id! } })
    const items = ((data[0] as { items?: ({ id: string } | null)[] } | undefined)?.items ?? []).map((i) => i?.id)
    if (!items.includes(ref.line_item_id)) throw notFound()
  }
  return { order_id: group.checkout_order_id, order_number: groupNumber(group.display_id), package_order_id: ref.package_order_id ?? null, line_item_id: ref.line_item_id ?? null }
}

/** The shopper's tickets: their account's, plus guest grievances sent from their confirmed email. */
async function ticketsOf(container: MedusaContainer, customerId: string, emails: string[]) {
  const support = container.resolve(SUPPORT_MODULE) as SupportModuleService
  const mine = await support.listTickets({ customer_id: customerId }, { relations: ["attachments", "messages"], take: 1000 })
  const byEmail = emails.length ? await support.listTickets({ contact_email: emails, customer_id: null }, { relations: ["attachments", "messages"], take: 1000 }) : []
  return [...mine, ...byEmail.filter((t) => !mine.some((m) => m.id === t.id))]
}

/** For "Download my data" (#39). */
export async function exportShopperTickets(container: MedusaContainer, customerId: string, emails: string[]) {
  return (await ticketsOf(container, customerId, emails)).map((t) => ({
    reference: ticketReference(t.type as TicketType, t.display_id),
    type: t.type,
    status: t.status,
    topic: t.topic,
    order_number: t.order_number,
    contact_name: t.contact_name,
    contact_email: t.contact_email,
    contact_phone: t.contact_phone,
    description: t.description,
    filed_at: t.created_at,
    resolved_at: t.resolved_at,
    resolution_note: t.resolution_note,
    photos: (t.attachments ?? []).length,
    // What the seller said, as our team recorded it (#93)
    seller_answer: t.seller_answer ?? null,
    seller_answered_at: t.seller_answered_at ?? null,
    escalated_to: t.escalated_to_id ?? null,
    escalated_from: t.escalated_from_id ?? null,
    // The thread (#186): the shopper's and our team's messages
    messages: [...(t.messages ?? [])].filter(Boolean).sort((a, b) => new Date(a!.created_at).getTime() - new Date(b!.created_at).getTime()).map((m) => ({ from: m!.author_type === "shopper" ? "you" : "our team", body: m!.body, at: m!.created_at })),
  }))
}

/**
 * For account erasure (#39). Decided here (conservative): the ticket record
 * stays for the grievance register (type, dates, status, resolution), but
 * everything about the person goes: the account link, contact details, the
 * seller's recorded answer and our internal note (both can quote them), the
 * text they wrote and their photos (files deleted from private storage).
 *
 * Safe to run again: a photo's record is deleted only once its file is
 * gone, and if any file can't be deleted this throws before the tickets
 * are unlinked, so the erasure fails and a retry finds the rest.
 */
export async function eraseShopperTickets(container: MedusaContainer, customerId: string, emails: string[], storage = getPrivateStorage()) {
  const support = container.resolve(SUPPORT_MODULE) as SupportModuleService
  const tickets = await ticketsOf(container, customerId, emails)
  const files = tickets.flatMap((t) => (t.attachments ?? []).filter(Boolean).map((a) => ({ id: a!.id, key: a!.file_key })))
  let failed = 0
  for (const f of files) {
    try {
      await storage.delete(f.key)
    } catch {
      failed++
      continue
    }
    await support.deleteTicketAttachments([f.id])
  }
  if (failed) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `${failed} ticket photo(s) couldn't be deleted yet. Please try again.`)
  // The thread (#186) goes too: their replies, and ours, which can quote them. The messages stay as blank rows for the record.
  const messages = tickets.flatMap((t) => (t.messages ?? []).filter(Boolean).map((m) => m!.id))
  if (messages.length) await support.updateTicketMessages(messages.map((id) => ({ id, body: "[Erased at the shopper's request]", author_id: null })) as never)
  if (tickets.length)
    await support.updateTickets(
      tickets.map((t) => ({ id: t.id, customer_id: null, contact_name: null, contact_email: null, contact_phone: null, description: "[Erased at the shopper's request]", line_item_id: null, seller_answer: t.seller_answer ? "[Erased at the shopper's request]" : null, admin_note: null })) as never
    )
  return tickets.length
}

type TicketRow = Record<string, any>

/** Admin view of a ticket, with whether it is past a due date. */
const messagesOf = (t: TicketRow) =>
  ((t.messages ?? []) as TicketRow[])
    .filter(Boolean)
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || String(a.id).localeCompare(String(b.id)))
const photosOf = (t: TicketRow, messageId: string | null) => ((t.attachments ?? []) as TicketRow[]).filter((a) => a && (a.message_id ?? null) === messageId)

/** What the shopper sees as the ticket's status. */
export const SHOPPER_STATUS: Record<TicketStatus, string> = {
  new: "Received",
  acknowledged: "With our team",
  waiting: "Waiting for you",
  resolved: "Resolved",
  escalated: "With the grievance officer",
}

/**
 * The shopper's view of their own ticket (#186): never the internal note,
 * the contact details or who in our team replied. `linked` is the other
 * end of an escalation (the grievance, or the problem it came from).
 */
export function shopperTicketView(t: TicketRow, linked: TicketRow | null = null, now = new Date(), sellerName: string | null = null) {
  const status = t.status as TicketStatus
  const open = ["new", "acknowledged", "waiting"].includes(status)
  return {
    id: t.id as string,
    reference: ticketReference(t.type, t.display_id),
    type: t.type as TicketType,
    status,
    status_label: SHOPPER_STATUS[status],
    subject: t.type === "grievance" ? "Complaint to the grievance officer" : t.topic && t.topic in TOPIC_LABEL ? TOPIC_LABEL[t.topic as ProblemTopic] : "Problem",
    order_id: t.order_id ?? null,
    order_number: t.order_number ?? null,
    reply_via: t.reply_via ?? null,
    description: t.description as string,
    photos: photosOf(t, null).length,
    created_at: t.created_at,
    acknowledged_at: t.acknowledged_at ?? null,
    resolve_by: t.type === "grievance" ? t.resolve_by : null,
    resolved_at: t.resolved_at ?? null,
    resolved_by: t.resolved_by ?? null,
    resolution_note: t.resolution_note ?? null,
    updated_at: t.last_message_at ?? t.updated_at ?? t.created_at,
    escalated_to: t.escalated_to_id && linked ? { id: linked.id as string, reference: ticketReference(linked.type, linked.display_id) } : null,
    escalated_from: t.escalated_from_id && linked ? { id: linked.id as string, reference: ticketReference(linked.type, linked.display_id) } : null,
    can_reply: open,
    can_solve: open,
    can_reopen: canReopen(t as never, now),
    reopen_until: status === "resolved" && t.resolved_at ? new Date(new Date(t.resolved_at).getTime() + SUPPORT_RULES.reopen_days * 86_400_000).toISOString() : null,
    can_escalate: t.type === "problem" && open,
    // The seller brought in (#93): their name, and whether they have answered (the answer reaches the shopper as our reply)
    seller: t.seller_id && t.seller_asked_at ? { name: sellerName ?? "The seller", answered: !!t.seller_answered_at } : null,
    messages: messagesOf(t).map((m) => ({ id: m.id as string, from: m.author_type === "shopper" ? ("you" as const) : ("team" as const), body: m.body as string, at: m.created_at, photos: photosOf(t, m.id).length })),
  }
}

/** One line per ticket for "My tickets". */
export function shopperTicketCard(t: TicketRow) {
  const status = t.status as TicketStatus
  return {
    id: t.id as string,
    reference: ticketReference(t.type, t.display_id),
    type: t.type as TicketType,
    status,
    status_label: SHOPPER_STATUS[status],
    subject: t.type === "grievance" ? "Complaint to the grievance officer" : t.topic && t.topic in TOPIC_LABEL ? TOPIC_LABEL[t.topic as ProblemTopic] : "Problem",
    preview: String(t.description ?? "").slice(0, 120),
    order_number: t.order_number ?? null,
    updated_at: t.last_message_at ?? t.updated_at ?? t.created_at,
  }
}

export function adminTicketView(t: TicketRow, now = new Date(), sellerNames: Map<string, string> = new Map()) {
  const open = !["resolved", "escalated"].includes(t.status)
  const ackBy = new Date(t.acknowledge_by)
  const resolveBy = new Date(t.resolve_by)
  return {
    id: t.id as string,
    reference: ticketReference(t.type, t.display_id),
    type: t.type as TicketType,
    status: t.status as TicketStatus,
    topic: (t.topic as string | null) ?? null,
    topic_label: t.topic && t.topic in TOPIC_LABEL ? TOPIC_LABEL[t.topic as ProblemTopic] : null,
    customer_id: (t.customer_id as string | null) ?? null,
    contact_name: t.contact_name ?? null,
    contact_email: t.contact_email ?? null,
    contact_phone: t.contact_phone ?? null,
    reply_via: t.reply_via ?? null,
    order_id: t.order_id ?? null,
    order_number: t.order_number ?? null,
    package_order_id: t.package_order_id ?? null,
    line_item_id: t.line_item_id ?? null,
    description: t.description as string,
    created_at: t.created_at,
    acknowledge_by: t.acknowledge_by,
    resolve_by: t.resolve_by,
    ack_sent_at: t.ack_sent_at ?? null,
    acknowledged_at: t.acknowledged_at ?? null,
    resolved_at: t.resolved_at ?? null,
    resolution_note: t.resolution_note ?? null,
    admin_note: t.admin_note ?? null,
    acknowledge_overdue: t.status === "new" && ackBy.getTime() < now.getTime(),
    resolve_overdue: open && resolveBy.getTime() < now.getTime(),
    resolved_by: t.resolved_by ?? null,
    reopened_count: Number(t.reopened_count ?? 0),
    escalated_to_id: t.escalated_to_id ?? null,
    escalated_from_id: t.escalated_from_id ?? null,
    last_message_at: t.last_message_at ?? null,
    seller: t.seller_id ? { id: t.seller_id as string, name: sellerNames.get(t.seller_id) ?? null, asked_at: t.seller_asked_at ?? null, answer: t.seller_answer ?? null, answered_at: t.seller_answered_at ?? null } : null,
    attachments: ((t.attachments ?? []) as TicketRow[]).filter(Boolean).map((a) => ({ id: a.id as string, message_id: (a.message_id as string | null) ?? null, mime_type: a.mime_type as string, size_bytes: Number(a.size_bytes) })),
    messages: messagesOf(t).map((m) => ({ id: m.id as string, author_type: m.author_type as "shopper" | "team", author_id: (m.author_id as string | null) ?? null, body: m.body as string, created_at: m.created_at })),
  }
}
