import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { NEWSLETTER_MODULE } from "../modules/newsletter"
import type NewsletterModuleService from "../modules/newsletter/service"
import { PRODUCT_REQUEST_MODULE } from "../modules/product-request"
import type ProductRequestModuleService from "../modules/product-request/service"
import { SHOPPER_AUTH_MODULE } from "../modules/shopper-auth"
import type ShopperAuthModuleService from "../modules/shopper-auth/service"
import { confirmCode, sendCode } from "./shopper-otp"
import { eraseShopperAccountWorkflow } from "../workflows/erase-shopper-account"
import { wishlistIds } from "./wishlist"
import { exportShopperTickets } from "./support"
import { exportShopperMessages } from "./messages/privacy"
import { exportShopperCare } from "./order-care/privacy"

/*
 * Download my data and delete my account (board #39, DPDP). Both only for
 * the signed-in shopper's own account; deleting needs a fresh one-time code
 * sent to the account's own number.
 */

export const DeleteAccount = z.object({ code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code.") }).strict()

type Customer = {
  id: string
  first_name: string | null
  last_name: string | null
  phone: string | null
  email: string | null
  created_at: string
  metadata: Record<string, unknown> | null
  addresses?: Record<string, unknown>[]
}

async function customer(container: MedusaContainer, id: string): Promise<Customer> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "customer",
    fields: ["id", "first_name", "last_name", "phone", "email", "created_at", "metadata", "addresses.*"],
    filters: { id },
  })
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "We couldn't find your account.")
  return data[0] as unknown as Customer
}

// Only a confirmed email links other records (newsletter, product requests) to
// the account. The unconfirmed one was typed at sign-up and never proved, so it
// could be someone else's address.
const emailsOf = (c: Customer) => (c.email ? [c.email.toLowerCase()] : [])

const ADDRESS_FIELDS = ["first_name", "last_name", "company", "address_1", "address_2", "city", "province", "postal_code", "country_code", "phone", "is_default_shipping", "is_default_billing"]
const pick = (o: Record<string, unknown> | null | undefined, keys: string[]) =>
  o ? Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]])) : null

/** Everything we hold about the shopper, as one JSON document. */
export async function exportShopperData(container: MedusaContainer, customerId: string) {
  const c = await customer(container, customerId)
  const emails = emailsOf(c)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "display_id", "status", "created_at", "currency_code", "email", "total", "items.title", "items.variant_title", "items.quantity", "items.unit_price", "shipping_address.*", "billing_address.*"],
    filters: { customer_id: customerId },
  })
  const newsletter: NewsletterModuleService = container.resolve(NEWSLETTER_MODULE)
  const requests: ProductRequestModuleService = container.resolve(PRODUCT_REQUEST_MODULE)
  const subs = emails.length ? await newsletter.listNewsletterSubscribers({ email: emails }, { select: ["email", "status", "created_at", "confirmed_at", "unsubscribed_at"] }) : []
  const reqs = emails.length ? await requests.listProductRequests({ email: emails }, { select: ["query", "details", "email", "status", "created_at"] }) : []
  const meta = c.metadata ?? {}
  return {
    exported_at: new Date().toISOString(),
    about: "Everything Selected by Mike holds about your account. Payment card details are never stored by us.",
    profile: {
      first_name: c.first_name,
      last_name: c.last_name,
      mobile: c.phone,
      email: c.email,
      email_unconfirmed: meta.email_unconfirmed ?? null,
      joined_at: c.created_at,
    },
    consents: {
      adult_confirmed_at: meta.adult_confirmed_at ?? null,
      privacy_consent_at: meta.privacy_consent_at ?? null,
      whatsapp_updates: meta.whatsapp_updates ?? false,
    },
    addresses: (c.addresses ?? []).map((a) => pick(a, ADDRESS_FIELDS)),
    orders: (orders as Record<string, any>[]).map((o) => ({
      number: o.display_id,
      placed_at: o.created_at,
      status: o.status,
      currency: o.currency_code,
      total: o.total,
      email: o.email,
      items: (o.items ?? []).map((i: Record<string, unknown>) => ({ title: i.title, variant: i.variant_title, quantity: i.quantity, unit_price: i.unit_price })),
      shipping_address: pick(o.shipping_address, ADDRESS_FIELDS),
      billing_address: pick(o.billing_address, ADDRESS_FIELDS),
    })),
    // Product ids saved to the wishlist (#86), newest first.
    wishlist: await wishlistIds(container, customerId),
    // Devices signed in now (#206)
    signed_in_devices: await (container.resolve(SHOPPER_AUTH_MODULE) as ShopperAuthModuleService).listShopperSessions({ customer_id: customerId }, { select: ["device", "signed_in_at", "last_seen_at"] }).then((rows) => rows.map((d) => pick(d, ["device", "signed_in_at", "last_seen_at"]))),
    newsletter: subs,
    product_requests: reqs,
    // Grievances and reported problems (#47, #185)
    support_tickets: await exportShopperTickets(container, customerId, emails),
    // SMS / WhatsApp choices and the messages we sent (#92)
    messages: await exportShopperMessages(container, customerId),
    // Package cancellations and refunds (#44); UPI IDs only as their last 4 characters
    ...(await exportShopperCare(container, customerId)),
  }
}

/** Texts a code to the account's own number to confirm deleting it. */
export async function sendDeleteCode(container: MedusaContainer, customerId: string) {
  const c = await customer(container, customerId)
  if (!c.phone) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Your account has no mobile number. Please contact support to delete it.")
  return sendCode(container, c.phone)
}

/** Checks the code, then erases the account (see workflows/erase-shopper-account). */
export async function deleteShopperAccount(container: MedusaContainer, customerId: string, code: string) {
  const c = await customer(container, customerId)
  if (!c.phone) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Your account has no mobile number. Please contact support to delete it.")
  await confirmCode(container, c.phone, code)
  await eraseShopperAccountWorkflow(container).run({ input: { customer_id: customerId } })
}
