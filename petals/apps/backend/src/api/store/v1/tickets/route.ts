import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { ownOrderLink, shopperTicketCard, type CreateProblemType, type MyTicketsQueryType } from "../../../../lib/support"
import { SUPPORT_MODULE } from "../../../../modules/support"
import type SupportModuleService from "../../../../modules/support/service"
import { createSupportTicketWorkflow } from "../../../../workflows/support-ticket"

/**
 * POST /store/v1/tickets (#185): report a problem. Signed-in shoppers only;
 * multipart with the form fields and up to 3 photos ("photos"). The order,
 * package and item must be the shopper's own (else 404). Photos are checked
 * by their bytes, re-encoded and stored encrypted in private storage.
 * Reply by email needs a confirmed email on the account.
 */
export async function POST(req: AuthenticatedMedusaRequest<CreateProblemType>, res: MedusaResponse) {
  const channel = req.publishable_key_context?.sales_channel_ids?.[0]
  if (!channel) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This store can't take tickets.")
  const customerId = req.auth_context.actor_id
  const b = req.validatedBody
  const customer = await req.scope.resolve(Modules.CUSTOMER).retrieveCustomer(customerId, { select: ["id", "first_name", "last_name", "email", "phone"] })
  // Only a confirmed email (customer.email is set by email verification, #34).
  if (b.reply_via === "email" && !customer.email) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Add and confirm an email in your profile to get replies by email, or choose SMS or WhatsApp.")
  if (b.reply_via !== "email" && !customer.phone) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Your account has no mobile number. Choose email instead.")
  const link = await ownOrderLink(req.scope, customerId, b)
  const files = ((req as unknown as { files?: { buffer: Buffer }[] }).files ?? []).filter((f) => f.buffer?.length)
  const { result } = await createSupportTicketWorkflow(req.scope).run({
    input: {
      type: "problem",
      sales_channel_id: channel,
      customer_id: customerId,
      contact_name: [customer.first_name, customer.last_name].filter(Boolean).join(" ") || null,
      contact_email: customer.email ?? null,
      contact_phone: customer.phone ?? null,
      reply_via: b.reply_via,
      topic: b.topic,
      order_id: link?.order_id ?? null,
      order_number: link?.order_number ?? null,
      package_order_id: link?.package_order_id ?? null,
      line_item_id: link?.line_item_id ?? null,
      description: b.description,
      photos_base64: files.map((f) => f.buffer.toString("base64")),
    },
  })
  res.status(201).json({ ticket: { id: result.id, reference: result.reference, photos: files.length, reply_via: b.reply_via } })
}

/**
 * GET /store/v1/tickets?limit=&offset= (#186): the signed-in shopper's own
 * tickets (problems, and grievances sent while signed in), latest activity
 * first. Always filtered by their id.
 */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { limit, offset, order_id } = req.validatedQuery as MyTicketsQueryType
  const customerId = req.auth_context.actor_id
  // Never list without an owner (an empty filter would match everyone's tickets).
  if (!customerId) return res.json({ tickets: [], count: 0, limit, offset })
  const support: SupportModuleService = req.scope.resolve(SUPPORT_MODULE)
  const [rows, count] = await support.listAndCountTickets(
    { customer_id: customerId, ...(order_id ? { order_id } : {}) },
    { select: ["id", "type", "display_id", "status", "topic", "description", "order_number", "created_at", "updated_at", "last_message_at"], order: { updated_at: "DESC", id: "DESC" }, take: limit, skip: offset }
  )
  res.json({ tickets: rows.map((t) => shopperTicketCard(t as never)), count, limit, offset })
}
