import type { MedusaContainer } from "@medusajs/framework/types"
import { SHOPPER_MESSAGES_MODULE } from "../../modules/shopper-messages"
import type ShopperMessagesModuleService from "../../modules/shopper-messages/service"

/** For "Download my data" (#39, #92): message choices with consent times, and the messages we sent (no text). */
export async function exportShopperMessages(container: MedusaContainer, customerId: string) {
  const svc = container.resolve(SHOPPER_MESSAGES_MODULE) as ShopperMessagesModuleService
  const [[pref], logs] = await Promise.all([
    svc.listMessagePreferences({ customer_id: customerId }, { take: 1 }),
    svc.listMessageLogs({ customer_id: customerId }, { select: ["template", "channel", "fell_back", "to_last4", "status", "sent_at", "created_at"], order: { created_at: "DESC" }, take: 1000 }),
  ])
  return {
    preferences: pref
      ? {
          order_updates_channel: pref.order_updates_channel,
          picks: { on: pref.picks_opt_in, consent_at: pref.picks_consent_at, withdrawn_at: pref.picks_withdrawn_at },
          offers: { on: pref.offers_opt_in, consent_at: pref.offers_consent_at, withdrawn_at: pref.offers_withdrawn_at },
        }
      : null,
    sent: logs.map((l) => ({ template: l.template, channel: l.channel, fell_back: l.fell_back, to_last4: l.to_last4, status: l.status, at: l.sent_at ?? l.created_at })),
  }
}

/** For account erasure (#39, #92): both are deleted for good. Safe to run again. */
export async function eraseShopperMessages(container: MedusaContainer, customerId: string) {
  const svc = container.resolve(SHOPPER_MESSAGES_MODULE) as ShopperMessagesModuleService
  const [prefs, logs] = await Promise.all([
    svc.listMessagePreferences({ customer_id: customerId }, { select: ["id"], withDeleted: true }),
    svc.listMessageLogs({ customer_id: customerId }, { select: ["id"], withDeleted: true, take: 100_000 }),
  ])
  if (prefs.length) await svc.deleteMessagePreferences(prefs.map((p) => p.id))
  if (logs.length) await svc.deleteMessageLogs(logs.map((l) => l.id))
  return { preferences: prefs.length, messages: logs.length }
}
