import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { ownOrderLink, type CreateGrievanceType } from "../../../../lib/support"
import { createSupportTicketWorkflow } from "../../../../workflows/support-ticket"

/**
 * POST /store/v1/grievances (#47): a complaint to the grievance officer,
 * signed in or not. An order can be linked only by its signed-in owner.
 * The acknowledgement email goes out on the worker straight after.
 * The answer holds the complaint as recorded (EC-283, rule 4(5)): it goes only
 * to whoever filed it, never to the email address, which could be a stranger's.
 * Turnstile and rate limits (per visitor and per email) run in the middlewares.
 */
export async function POST(req: MedusaStoreRequest<CreateGrievanceType>, res: MedusaResponse) {
  const channel = req.publishable_key_context?.sales_channel_ids?.[0]
  if (!channel) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This store can't take complaints.")
  const b = req.validatedBody
  const customerId = (req as { auth_context?: { actor_id?: string } }).auth_context?.actor_id || null
  const link = await ownOrderLink(req.scope, customerId, { order_id: b.order_id })
  const { result } = await createSupportTicketWorkflow(req.scope).run({
    input: {
      type: "grievance",
      sales_channel_id: channel,
      customer_id: customerId,
      contact_name: b.name,
      contact_email: b.email.toLowerCase(),
      contact_phone: b.phone ?? null,
      reply_via: "email",
      topic: null,
      order_id: link?.order_id ?? null,
      order_number: link?.order_number ?? null,
      package_order_id: null,
      line_item_id: null,
      description: b.description,
    },
  })
  // The id opens it in My tickets (#93) for a signed-in shopper; lookups always check the owner.
  res.status(201).json({
    grievance: {
      id: customerId ? result.id : undefined,
      reference: result.reference,
      acknowledge_by: result.acknowledge_by,
      resolve_by: result.resolve_by,
      copy: { filed_at: result.filed_at, name: b.name, email: b.email.toLowerCase(), phone: b.phone ?? null, order_number: link?.order_number ?? null, description: result.description },
    },
  })
}
