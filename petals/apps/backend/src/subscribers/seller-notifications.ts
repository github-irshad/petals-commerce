import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import SellerProductLink from "../links/seller-product"
import type { SellerTemplate } from "../lib/notifications/templates"
import { notifySellerWorkflow } from "../workflows/notify-seller"

type ApplicationDecided = { seller_id: string; status: "approved" | "needs_changes" | "closed"; check_id: string; note: string | null }
const APPLICATION_TEMPLATE: Record<ApplicationDecided["status"], SellerTemplate> = {
  approved: "seller-application-approved",
  needs_changes: "seller-application-changes",
  closed: "seller-application-rejected",
}
type ListingMoved = { product_id: string; move: string; status: string; review_id: string; reason: string | null }

type ChangeRequested = { seller_id: string; change_id: string; kind: string; last4: string | null }
type ChangeDecided = { seller_id: string; change_id: string; kind: string; status: string; note: string | null }
type HealthAction = { seller_id: string | null; action_id: string; kind: string; reason: string }
type AccountNotice = { seller_id: string; what: "pickup" | "password"; key: string }

/**
 * Tells sellers about decisions on their application and products (board
 * #106). Runs in the background (subscribers run on the worker), so the
 * admin's click never waits for an email or WhatsApp provider.
 */
export default async function sellerNotifications({ event, container }: SubscriberArgs<ApplicationDecided | ListingMoved | ChangeRequested | ChangeDecided | AccountNotice | HealthAction>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    if (event.name === "seller.application_decided") {
      const d = event.data as ApplicationDecided
      await notifySellerWorkflow(container).run({
        input: {
          seller_id: d.seller_id,
          template: APPLICATION_TEMPLATE[d.status],
          data: { note: d.note },
          key: `application:${d.check_id}`,
          // A rejected seller can't sign in to read it, so the email always goes.
          always_email: d.status === "closed",
        },
      })
      return
    }
    // Settings changes (#131): the owner's email always hears about them.
    if (event.name === "seller.change_requested") {
      const { seller_id, change_id, kind, last4 } = event.data as ChangeRequested
      await notifySellerWorkflow(container).run({ input: { seller_id, template: "seller-change-requested", data: { kind, last4 }, key: `change:${change_id}`, always_email: true } })
      return
    }
    if (event.name === "seller.change_decided") {
      const { seller_id, change_id, kind, status, note } = event.data as ChangeDecided
      if (status === "cancelled") return
      await notifySellerWorkflow(container).run({ input: { seller_id, template: "seller-change-decided", data: { kind, approved: status === "approved", note }, key: `change-decided:${change_id}`, always_email: true } })
      return
    }
    if (event.name === "seller.health_action") {
      const { seller_id, action_id, kind, reason } = event.data as HealthAction
      if (!seller_id) return
      await notifySellerWorkflow(container).run({ input: { seller_id, template: "seller-health-action", data: { kind, reason }, key: `health:${action_id}:${kind}`, always_email: true } })
      return
    }
    if (event.name === "seller.account_notice") {
      const { seller_id, what, key } = event.data as AccountNotice
      await notifySellerWorkflow(container).run({ input: { seller_id, template: "seller-account-notice", data: { what }, key: `account:${key}`, always_email: true } })
      return
    }
    const d = event.data as ListingMoved
    const template: SellerTemplate | null =
      d.move === "approve" ? "seller-product-approved" : d.move === "send_back" ? "seller-product-sent-back" : d.move === "price_change" ? "seller-product-price-review" : null
    if (!template) return
    const query = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: SellerProductLink.entryPoint,
      fields: ["seller_id", "product.title"],
      filters: { product_id: d.product_id },
    })
    if (!data[0]) return
    await notifySellerWorkflow(container).run({
      input: {
        seller_id: data[0].seller_id,
        template,
        data: { product_title: data[0].product?.title ?? "Your product", reason: d.reason },
        key: `listing:${d.review_id}`,
      },
    })
  } catch (e) {
    logger.error(`seller-notifications: ${event.name}: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = {
  event: ["seller.application_decided", "listing.moved", "seller.change_requested", "seller.change_decided", "seller.account_notice", "seller.health_action"],
}
