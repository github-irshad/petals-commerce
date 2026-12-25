import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { SHOPPER_MESSAGES_MODULE } from "../../modules/shopper-messages"
import type ShopperMessagesModuleService from "../../modules/shopper-messages/service"
import type { MessageChannel } from "./channels"

/*
 * Message preferences (#92, design canvas "Account" profile, "Messages from
 * us"): order updates are always on (the shopper picks WhatsApp or SMS);
 * Mike's picks and Sales and offers are off until the shopper turns them
 * on, with the time of each consent and withdrawal kept. Stored in our own
 * model, never in customer metadata. A shopper without a row yet gets the
 * defaults, taking their sign-up choices (#33 "order updates on WhatsApp
 * too", #162 picks/offers) as the starting point.
 */

export const UpdateMessagePrefs = z
  .object({
    order_updates_channel: z.enum(["whatsapp", "sms"]).optional(),
    picks: z.boolean().optional(),
    offers: z.boolean().optional(),
  })
  .strict()
  .refine((b) => Object.keys(b).length > 0, "Nothing to change.")
export type UpdateMessagePrefsType = z.infer<typeof UpdateMessagePrefs>

/** GET /admin/v1/customers/:id/messages query. */
export const MessageLogQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict()

type Row = Record<string, any>
export type MessagePrefsView = {
  order_updates: { on: true; channel: MessageChannel }
  picks: { on: boolean; consent_at: string | null }
  offers: { on: boolean; consent_at: string | null }
}

const view = (p: Row): MessagePrefsView => ({
  order_updates: { on: true, channel: p.order_updates_channel },
  picks: { on: !!p.picks_opt_in, consent_at: p.picks_opt_in && p.picks_consent_at ? new Date(p.picks_consent_at).toISOString() : null },
  offers: { on: !!p.offers_opt_in, consent_at: p.offers_opt_in && p.offers_consent_at ? new Date(p.offers_consent_at).toISOString() : null },
})

/** The shopper's row, created from their sign-up choices the first time. */
async function ensure(container: MedusaContainer, customerId: string): Promise<Row> {
  const svc = container.resolve(SHOPPER_MESSAGES_MODULE) as ShopperMessagesModuleService
  const [row] = await svc.listMessagePreferences({ customer_id: customerId }, { take: 1 })
  if (row) return row as unknown as Row
  const c = await container.resolve(Modules.CUSTOMER).retrieveCustomer(customerId, { select: ["id", "metadata"] })
  const meta = (c.metadata ?? {}) as Record<string, unknown>
  const old = (meta.message_prefs ?? {}) as Record<string, unknown>
  const now = new Date()
  try {
    return (await svc.createMessagePreferences({
      customer_id: customerId,
      // Sign-up "order updates on WhatsApp too" (#33); unticked means SMS.
      order_updates_channel: meta.whatsapp_updates === false ? "sms" : "whatsapp",
      picks_opt_in: old.picks === true,
      picks_consent_at: old.picks === true ? now : null,
      offers_opt_in: old.offers === true,
      offers_consent_at: old.offers === true ? now : null,
    } as never)) as unknown as Row
  } catch {
    // Two requests at once: the other one created it.
    const [again] = await svc.listMessagePreferences({ customer_id: customerId }, { take: 1 })
    return again as unknown as Row
  }
}

export async function getMessagePrefs(container: MedusaContainer, customerId: string) {
  return view(await ensure(container, customerId))
}

/** The channel order updates go on first; WhatsApp when nothing is set. */
export async function orderUpdatesChannel(container: MedusaContainer, customerId: string): Promise<MessageChannel> {
  const svc = container.resolve(SHOPPER_MESSAGES_MODULE) as ShopperMessagesModuleService
  const [row] = await svc.listMessagePreferences({ customer_id: customerId }, { select: ["order_updates_channel"], take: 1 })
  if (row) return row.order_updates_channel as MessageChannel
  return (await ensure(container, customerId)).order_updates_channel
}

export async function setMessagePrefs(container: MedusaContainer, customerId: string, input: UpdateMessagePrefsType) {
  const svc = container.resolve(SHOPPER_MESSAGES_MODULE) as ShopperMessagesModuleService
  const row = await ensure(container, customerId)
  const now = new Date()
  const update: Record<string, unknown> = { id: row.id }
  if (input.order_updates_channel) update.order_updates_channel = input.order_updates_channel
  for (const k of ["picks", "offers"] as const) {
    const want = input[k]
    if (want === undefined || want === !!row[`${k}_opt_in`]) continue
    update[`${k}_opt_in`] = want
    // Consent is recorded when given; withdrawal when taken back.
    if (want) Object.assign(update, { [`${k}_consent_at`]: now, [`${k}_withdrawn_at`]: null })
    else update[`${k}_withdrawn_at`] = now
  }
  await svc.updateMessagePreferences(update as never)
  return getMessagePrefs(container, customerId)
}
