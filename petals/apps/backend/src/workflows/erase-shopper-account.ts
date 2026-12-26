import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { INotificationModuleService } from "@medusajs/framework/types"
import { NEWSLETTER_MODULE } from "../modules/newsletter"
import type NewsletterModuleService from "../modules/newsletter/service"
import { PRODUCT_REQUEST_MODULE } from "../modules/product-request"
import type ProductRequestModuleService from "../modules/product-request/service"
import { SHOPPER_AUTH_MODULE } from "../modules/shopper-auth"
import type ShopperAuthModuleService from "../modules/shopper-auth/service"
import { clearWishlist } from "../lib/wishlist"
import { eraseShopperTickets } from "../lib/support"
import { deleteCartsWithAddresses } from "../lib/cart-retention"
import { eraseShopperMessages } from "../lib/messages/privacy"
import { careInProgress, eraseShopperCare } from "../lib/order-care/privacy"
import { ORDER_GROUP_MODULE } from "../modules/order-group"
import type OrderGroupModuleService from "../modules/order-group/service"

/*
 * Delete my account (board #39, DPDP right to erasure). Decided 17 Dec 2026:
 * - erased at once once the shopper confirms with a fresh code (no grace period);
 * - refused while any order is in progress (docs/lifecycles.md §1: a seller
 *   order is done when its order.status is completed or canceled);
 * - orders are kept for GST with invoice data only: unlinked from the account,
 *   order email and address phone numbers blanked (erasing them after the
 *   retention period is a later job);
 * - everything else is hard-deleted (Medusa's own customer delete is a soft
 *   delete, which would keep the personal data in the row).
 *
 * Erasure can't be undone, so the steps have no compensation; each one is
 * safe to run again, and a failed run is finished by retrying.
 */

const IN_PROGRESS = ["pending", "requires_action", "draft"]

type Subject = { customer_id: string; phone: string | null; emails: string[]; identity_ids: string[]; cart_address_ids?: string[] }

const eraseShopperCheckStep = createStep("erase-shopper-check", async (input: { customer_id: string }, { container }) => {
  const orders = container.resolve(Modules.ORDER)
  const open = await orders.listOrders({ customer_id: input.customer_id, status: IN_PROGRESS } as never, { select: ["id"], take: 1 })
  if (open.length) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You have orders in progress. You can delete your account once they're complete.")
  }
  // A cancellation waiting for the team or a refund not yet settled (#44) counts as in progress.
  if (await careInProgress(container, input.customer_id)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "You have a cancellation or refund in progress. You can delete your account once it's done.")
  }
  const customer = (await container.resolve(Modules.CUSTOMER).retrieveCustomer(input.customer_id, {
    select: ["id", "phone", "email", "metadata"],
  })) as { id: string; phone: string | null; email: string | null; metadata: Record<string, unknown> | null }
  // Only a confirmed email: metadata.email_unconfirmed was never proved and could be someone else's.
  const emails = customer.email ? [customer.email.toLowerCase()] : []
  const identities = await container.resolve(Modules.AUTH).listAuthIdentities({ app_metadata: { customer_id: input.customer_id } } as never, { select: ["id"] })
  // The bags' address rows (#80), collected up front so the delete step always knows them.
  const bags = (await container.resolve(Modules.CART).listCarts({ customer_id: input.customer_id }, { select: ["id", "shipping_address_id", "billing_address_id"] })) as unknown as { shipping_address_id?: string | null; billing_address_id?: string | null }[]
  const cart_address_ids = bags.flatMap((c) => [c.shipping_address_id, c.billing_address_id]).filter((a): a is string => !!a)
  return new StepResponse<Subject>({ customer_id: customer.id, phone: customer.phone, emails: [...new Set(emails)], identity_ids: identities.map((i) => i.id), cart_address_ids })
})

const eraseShopperOrdersStep = createStep("erase-shopper-orders", async (s: Subject, { container }) => {
  const orders = container.resolve(Modules.ORDER)
  const list = (await orders.listOrders({ customer_id: s.customer_id }, { select: ["id", "shipping_address.id", "billing_address.id"], relations: ["shipping_address", "billing_address"] })) as unknown as {
    id: string
    shipping_address?: { id: string } | null
    billing_address?: { id: string } | null
  }[]
  // Order groups (ADR-004) are unlinked from the account too.
  const groupModule = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  const groups = await groupModule.listOrderGroups({ customer_id: s.customer_id }, { select: ["id"] })
  if (groups.length) await groupModule.updateOrderGroups(groups.map((g) => ({ id: g.id, customer_id: null })))
  if (!list.length) return new StepResponse({ orders: 0 })
  await orders.updateOrders(list.map((o) => ({ id: o.id, customer_id: null, email: null })) as never)
  const addressIds = list.flatMap((o) => [o.shipping_address?.id, o.billing_address?.id]).filter((id): id is string => !!id)
  if (addressIds.length) await orders.updateOrderAddresses(addressIds.map((id) => ({ id, phone: null })) as never)
  return new StepResponse({ orders: list.length })
})

const eraseShopperRecordsStep = createStep("erase-shopper-records", async (s: Subject, { container }) => {
  // Carts (they hold email and addresses).
  // Deleting a bag leaves its address rows behind (#80), so they are deleted FIRST (the bag's
  // references are ON DELETE SET NULL): if the step then fails, a retry still finds the bags.
  // The ids collected by the check step are included too, so nothing is lost between attempts.
  const carts = container.resolve(Modules.CART)
  const owned = (await carts.listCarts({ customer_id: s.customer_id }, { select: ["id", "shipping_address_id", "billing_address_id"] })) as unknown as { id: string; shipping_address_id?: string | null; billing_address_id?: string | null }[]
  const addressIds = [...(s.cart_address_ids ?? []), ...owned.flatMap((c) => [c.shipping_address_id, c.billing_address_id])].filter((a): a is string => !!a)
  const cartIds = owned.map((c) => c.id)
  await deleteCartsWithAddresses(carts, cartIds, addressIds)

  // Newsletter sign-ups and the email on product requests (the request itself stays).
  if (s.emails.length) {
    const newsletter: NewsletterModuleService = container.resolve(NEWSLETTER_MODULE)
    const subs = await newsletter.listNewsletterSubscribers({ email: s.emails }, { select: ["id"] })
    if (subs.length) await newsletter.deleteNewsletterSubscribers(subs.map((x) => x.id))
    const requests: ProductRequestModuleService = container.resolve(PRODUCT_REQUEST_MODULE)
    const reqs = await requests.listProductRequests({ email: s.emails }, { select: ["id"] })
    if (reqs.length) await requests.updateProductRequests(reqs.map((r) => ({ id: r.id, email: null })))
  }

  // Saved products (#86).
  await clearWishlist(container, s.customer_id)

  // Message choices and the sent-messages log (#92).
  await eraseShopperMessages(container, s.customer_id)

  // Grievances and reported problems (#47, #185): personal details, text and photos go; the record stays.
  await eraseShopperTickets(container, s.customer_id, s.emails)

  // Cancellations and refunds (#44): the money record stays, the shopper's details and text go.
  await eraseShopperCare(container, s.customer_id)

  // Email confirmation codes (#34): they hold the addresses the shopper tried.
  const shopperAuth: ShopperAuthModuleService = container.resolve(SHOPPER_AUTH_MODULE)
  const emailCodes = await shopperAuth.listShopperEmailCodes({ customer_id: s.customer_id }, { select: ["id"] })
  if (emailCodes.length) await shopperAuth.deleteShopperEmailCodes(emailCodes.map((c) => c.id))

  // Signed-in devices (#206).
  const devices = await shopperAuth.listShopperSessions({ customer_id: s.customer_id }, { select: ["id"] })
  if (devices.length) await shopperAuth.deleteShopperSessions(devices.map((d) => d.id))

  // Sign-in code state for the number.
  if (s.phone) {
    const otp: ShopperAuthModuleService = container.resolve(SHOPPER_AUTH_MODULE)
    const rows = await otp.listPhoneOtps({ phone: s.phone }, { select: ["id"] })
    if (rows.length) await otp.deletePhoneOtps(rows.map((r) => r.id))
  }

  // Messages we sent them (the log keeps the phone number or email).
  // deleteNotifications comes from MedusaService; Medusa's interface doesn't list it.
  const notifications = container.resolve<INotificationModuleService & { deleteNotifications(ids: string[]): Promise<void> }>(Modules.NOTIFICATION)
  const to = [s.phone, ...s.emails].filter((v): v is string => !!v)
  const sent = [
    ...(await notifications.listNotifications({ receiver_id: s.customer_id }, { select: ["id"] })),
    ...(to.length ? await notifications.listNotifications({ to }, { select: ["id"] }) : []),
  ]
  if (sent.length) await notifications.deleteNotifications([...new Set(sent.map((n) => n.id))])
  return new StepResponse({ carts: cartIds.length })
})

const eraseShopperCustomerStep = createStep("erase-shopper-customer", async (s: Subject, { container }) => {
  // Sign-in identities (with their phone_otp provider identity).
  if (s.identity_ids.length) await container.resolve(Modules.AUTH).deleteAuthIdentities(s.identity_ids)
  // Links to the customer (e.g. groups, payment account holders), then the customer and addresses for good.
  await container.resolve(ContainerRegistrationKeys.LINK).delete({ [Modules.CUSTOMER]: { customer_id: s.customer_id } })
  const customers = container.resolve(Modules.CUSTOMER)
  const addresses = await customers.listCustomerAddresses({ customer_id: s.customer_id }, { select: ["id"] })
  if (addresses.length) await customers.deleteCustomerAddresses(addresses.map((a) => a.id))
  await customers.deleteCustomers([s.customer_id])
  return new StepResponse({ erased: true })
})

export const eraseShopperAccountWorkflow = createWorkflow("erase-shopper-account", (input: { customer_id: string }) => {
  const subject = eraseShopperCheckStep(input)
  eraseShopperOrdersStep(subject)
  eraseShopperRecordsStep(subject)
  const done = eraseShopperCustomerStep(subject)
  return new WorkflowResponse(done)
})
