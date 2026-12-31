import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError } from "@medusajs/framework/utils"
import { emitEventStep } from "@medusajs/medusa/core-flows"
import { createHash, randomUUID } from "node:crypto"
import { SUPPORT_MODULE } from "../modules/support"
import type SupportModuleService from "../modules/support/service"
import { canMove, dueDates, MAX_TICKET_PHOTOS, ticketReference, type TicketStatus, type TicketType } from "../lib/support"
import { toTicketPhoto } from "../lib/support-photos"
import { getPrivateStorage } from "../lib/private-storage"
import { encryptFile } from "../lib/sensitive-data"

/** Emitted once a ticket is filed (data: id, type); the grievance acknowledgement email listens (#47). */
export const SUPPORT_TICKET_CREATED = "sbm.support_ticket.created"

export type CreateTicketInput = {
  type: TicketType
  sales_channel_id: string
  customer_id: string | null
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
  reply_via: "sms" | "whatsapp" | "email" | null
  topic: string | null
  order_id: string | null
  order_number: string | null
  package_order_id: string | null
  line_item_id: string | null
  description: string
  // Photos as base64 (workflow input is plain JSON); checked and re-encoded in the first step
  photos_base64?: string[]
}

export const checkTicketPhotosStep = createStep("check-ticket-photos", async (input: { photos_base64?: string[] }) => {
  const photos = input.photos_base64 ?? []
  if (photos.length > MAX_TICKET_PHOTOS) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Add up to ${MAX_TICKET_PHOTOS} photos.`)
  const out: string[] = []
  for (const p of photos) out.push((await toTicketPhoto(Buffer.from(p, "base64"))).toString("base64"))
  return new StepResponse(out)
})

export const createTicketStep = createStep(
  "create-ticket",
  async (input: CreateTicketInput, { container }) => {
    const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
    const { photos_base64: _photos, ...fields } = input
    const ticket = await support.createTickets({ ...fields, status: "new", ...dueDates(new Date()) } as never)
    const row = ticket as unknown as { id: string; display_id: number; type: TicketType; acknowledge_by: Date; resolve_by: Date; created_at: Date; description: string }
    return new StepResponse(
      { id: row.id, type: row.type, reference: ticketReference(row.type, row.display_id), acknowledge_by: row.acknowledge_by, resolve_by: row.resolve_by, filed_at: row.created_at, description: row.description },
      row.id
    )
  },
  async (id, { container }) => {
    if (!id) return
    await (container.resolve(SUPPORT_MODULE) as SupportModuleService).deleteTickets(id)
  }
)

export const storeTicketPhotosStep = createStep(
  "store-ticket-photos",
  async (input: { ticket_id: string; message_id?: string | null; photos: string[] }, { container }) => {
    const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
    const keys: string[] = []
    try {
      const rows: Record<string, unknown>[] = []
      for (const b64 of input.photos) {
        const file = Buffer.from(b64, "base64")
        // Generated key: the uploaded file name is never used.
        const key = `support/${input.ticket_id}/${randomUUID()}.webp.enc`
        await getPrivateStorage().put(key, encryptFile(file, key), "application/octet-stream")
        keys.push(key)
        rows.push({ ticket_id: input.ticket_id, message_id: input.message_id ?? null, file_key: key, mime_type: "image/webp", size_bytes: file.length, sha256: createHash("sha256").update(file).digest("hex") })
      }
      if (rows.length) await support.createTicketAttachments(rows as never)
    } catch (e) {
      await Promise.all(keys.map((k) => getPrivateStorage().delete(k).catch(() => undefined)))
      throw e
    }
    return new StepResponse(keys.length, keys)
  },
  async (keys) => {
    if (!keys?.length) return
    await Promise.all(keys.map((k) => getPrivateStorage().delete(k).catch(() => undefined)))
  }
)

/** Files a grievance (#47) or problem (#185): photos checked first, then the ticket, then its photos, then the event. */
export const createSupportTicketWorkflow = createWorkflow("create-support-ticket", (input: CreateTicketInput) => {
  const photos = checkTicketPhotosStep(input)
  const ticket = createTicketStep(input)
  const store = transform({ ticket, photos }, ({ ticket, photos }) => ({ ticket_id: ticket.id, photos }))
  storeTicketPhotosStep(store)
  const event = transform({ ticket }, ({ ticket }) => ({ eventName: SUPPORT_TICKET_CREATED, data: { id: ticket.id, type: ticket.type } }))
  emitEventStep(event)
  return new WorkflowResponse(ticket)
})

export type UpdateTicketInput = { id: string; status?: TicketStatus; resolution_note?: string; admin_note?: string | null }

const updateTicketStep = createStep(
  "update-ticket",
  async (input: UpdateTicketInput, { container }) => {
    const support: SupportModuleService = container.resolve(SUPPORT_MODULE)
    const [before] = await support.listTickets({ id: input.id }, { take: 1 })
    if (!before) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ticket not found.")
    const from = before.status as TicketStatus
    const to = input.status ?? from
    if (!canMove(from, to)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `A ${from} ticket can't be moved to ${to}.`)
    if (from === "resolved" && input.resolution_note !== undefined) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This ticket is resolved; its resolution note can't be changed.")
    const note = input.resolution_note ?? before.resolution_note
    if (to === "resolved" && from !== "resolved" && !note) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Write a resolution note for the shopper before resolving.")
    const now = new Date()
    const update: Record<string, unknown> = { id: before.id }
    if (input.admin_note !== undefined) update.admin_note = input.admin_note
    if (input.resolution_note !== undefined) update.resolution_note = input.resolution_note
    if (to !== from) {
      update.status = to
      if (to === "acknowledged" || (to === "resolved" && !before.acknowledged_at)) update.acknowledged_at = now
      if (to === "resolved") Object.assign(update, { resolved_at: now, resolved_by: "team" })
    }
    const after = await support.updateTickets(update as never)
    const restore = { id: before.id, status: before.status, admin_note: before.admin_note, resolution_note: before.resolution_note, acknowledged_at: before.acknowledged_at, resolved_at: before.resolved_at, resolved_by: before.resolved_by }
    return new StepResponse(after, restore)
  },
  async (restore, { container }) => {
    if (!restore) return
    await (container.resolve(SUPPORT_MODULE) as SupportModuleService).updateTickets(restore as never)
  }
)

/** Admin: status (docs/lifecycles.md §12), resolution note, internal note. */
export const updateSupportTicketWorkflow = createWorkflow("update-support-ticket", (input: UpdateTicketInput) => new WorkflowResponse(updateTicketStep(input)))
