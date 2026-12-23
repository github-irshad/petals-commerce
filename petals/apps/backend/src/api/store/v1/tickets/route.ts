import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { ownOrderLink, type CreateProblemType } from "../../../../lib/support"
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
  res.status(201).json({ ticket: { reference: result.reference, photos: files.length, reply_via: b.reply_via } })
}
