import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ORDER_GROUP_MODULE } from "../../modules/order-group"
import type OrderGroupModuleService from "../../modules/order-group/service"
import { SHOPPER_MESSAGES_MODULE } from "../../modules/shopper-messages"
import type ShopperMessagesModuleService from "../../modules/shopper-messages/service"
import { groupNumber } from "../order-group/number"
import { getBrandConfigForSalesChannels } from "../brand-config"
import { sendWithFallback, type MessageChannel } from "./channels"
import { orderUpdatesChannel } from "./preferences"
import { renderOrderMessage, type OrderMessageData, type OrderMessageTemplate } from "./templates"

/*
 * Order updates by WhatsApp / SMS (#92), on the worker. Only to the
 * shopper's own VERIFIED mobile: the account's number, proved by the
 * sign-in code (#33). Guest checkouts (no account) get none. Order updates
 * can't be turned off; the shopper's choice of WhatsApp or SMS decides
 * which goes first. Once per event: `event_key` (event + record) is unique
 * in the message log, so a redelivered event sends nothing new; a failed
 * send can be retried by the next delivery of the same event.
 */

type Row = Record<string, any>
const STALE_MS = 10 * 60_000
const shop = () => (process.env.STOREFRONT_URL || "http://localhost:8000/in").replace(/\/$/, "")

export type OrderRef = { checkout_order_id: string } | { package_order_id: string }
export type MessageResult = { status: "sent" | "failed" | "skipped" | "duplicate"; channel?: MessageChannel; reason?: string }

/** The order group (and so the shopper and order number) behind a checkout or a package. */
async function groupOf(container: MedusaContainer, ref: OrderRef) {
  const groups = container.resolve(ORDER_GROUP_MODULE) as OrderGroupModuleService
  if ("checkout_order_id" in ref) return (await groups.listOrderGroups({ checkout_order_id: ref.checkout_order_id }, { take: 1 }))[0] ?? null
  const [a] = await groups.listPaymentAllocations({ order_id: ref.package_order_id }, { relations: ["order_group"], take: 1 })
  return (a?.order_group as unknown as Row | undefined) ?? null
}

export async function sendOrderMessage(
  container: MedusaContainer,
  template: OrderMessageTemplate,
  ref: OrderRef,
  eventKey: string,
  extra: Pick<OrderMessageData, "courier" | "tracking_url" | "reason"> = {}
): Promise<MessageResult> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const svc = container.resolve(SHOPPER_MESSAGES_MODULE) as ShopperMessagesModuleService
  const group = (await groupOf(container, ref)) as Row | null
  if (!group?.customer_id) return { status: "skipped", reason: "no_account" }

  const { data: customers } = await query.graph({ entity: "customer", fields: ["id", "phone", "has_account"], filters: { id: group.customer_id } })
  const c = customers[0] as Row | undefined
  // Accounts only: their number was verified by the sign-in code.
  const phone = c?.has_account === true && typeof c.phone === "string" && /^\+91[6-9]\d{9}$/.test(c.phone) ? c.phone : null
  if (!phone) return { status: "skipped", reason: "no_verified_mobile" }

  // Once per event: the log row is claimed first (unique event_key).
  let log: Row
  let attempt = 1
  try {
    log = (await svc.createMessageLogs({ customer_id: group.customer_id, event_key: eventKey, template, to_last4: phone.slice(-4), status: "sending", resource_type: "order_group", resource_id: group.id } as never)) as unknown as Row
  } catch {
    const [existing] = (await svc.listMessageLogs({ event_key: eventKey }, { take: 1 })) as unknown as Row[]
    if (!existing) return { status: "failed", reason: "log" }
    const stale = existing.status === "sending" && Date.now() - new Date(existing.updated_at).getTime() > STALE_MS
    if (existing.status !== "failed" && !stale) return { status: "duplicate" }
    log = existing
    attempt = 2
  }

  const { data: orders } = await query.graph({ entity: "order", fields: ["id", "sales_channel_id"], filters: { id: group.checkout_order_id } })
  const channelId = (orders[0] as Row | undefined)?.sales_channel_id as string | undefined
  const brand = channelId ? await getBrandConfigForSalesChannels(container, [channelId], ["notification_templates"]) : null
  const refs = ((brand?.notification_templates ?? {}) as Record<string, Partial<Record<MessageChannel, string>>>)[template] ?? {}

  const text = renderOrderMessage(template, { order_number: groupNumber(group.display_id), url: `${shop()}/account/orders/details/${group.checkout_order_id}`, ...extra })
  const preferred = await orderUpdatesChannel(container, group.customer_id)
  const out = await sendWithFallback(
    container,
    preferred,
    { to: phone, template, text, key: `msg:${eventKey}:${attempt}:${Date.now()}`, receiver_id: group.customer_id, resource_id: group.id, resource_type: "order_group" },
    { whatsapp: typeof refs.whatsapp === "string" ? refs.whatsapp : undefined, sms: typeof refs.sms === "string" ? refs.sms : undefined }
  )
  if (out.sent) {
    await svc.updateMessageLogs({ id: log.id, status: "sent", channel: out.channel, fell_back: out.fell_back, failure_code: null, sent_at: new Date() } as never)
    return { status: "sent", channel: out.channel }
  }
  await svc.updateMessageLogs({ id: log.id, status: "failed", failure_code: out.code } as never)
  return { status: "failed", reason: out.code }
}
