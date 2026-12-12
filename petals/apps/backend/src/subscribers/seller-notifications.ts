import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import SellerProductLink from "../links/seller-product"
import type { SellerTemplate } from "../lib/notifications/templates"
import { notifySellerWorkflow } from "../workflows/notify-seller"

type ApplicationDecided = { seller_id: string; status: "approved" | "needs_changes"; check_id: string; note: string | null }
type ListingMoved = { product_id: string; move: string; status: string; review_id: string; reason: string | null }

/**
 * Tells sellers about decisions on their application and products (board
 * #106). Runs in the background (subscribers run on the worker), so the
 * admin's click never waits for an email or WhatsApp provider.
 */
export default async function sellerNotifications({ event, container }: SubscriberArgs<ApplicationDecided | ListingMoved>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    if (event.name === "seller.application_decided") {
      const d = event.data as ApplicationDecided
      await notifySellerWorkflow(container).run({
        input: {
          seller_id: d.seller_id,
          template: d.status === "approved" ? "seller-application-approved" : "seller-application-changes",
          data: { note: d.note },
          key: `application:${d.check_id}`,
        },
      })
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
  event: ["seller.application_decided", "listing.moved"],
}
