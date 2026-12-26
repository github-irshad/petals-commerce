import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { SELLER_MODULE } from "../modules/seller"
import type SellerModuleService from "../modules/seller/service"
import { renderTemplate, type SellerTemplate } from "../lib/notifications/templates"

/**
 * Sends one seller notification on every channel the seller chose (board
 * #106): email to the owner's email, WhatsApp and SMS to the owner's mobile.
 * Each channel is tried on its own, so a missing or failing provider doesn't
 * stop the others. The idempotency key stops duplicates when an event is
 * delivered twice.
 */
export const SELLER_CHANNELS = ["email", "whatsapp", "sms"] as const
export type SellerChannel = (typeof SELLER_CHANNELS)[number]

/** Reads the stored preference ({ channels: [...] }); email when unset. */
export function sellerChannels(stored: unknown): SellerChannel[] {
  const value = (stored as { channels?: unknown } | null)?.channels
  const list = Array.isArray(value) ? value.filter((c): c is SellerChannel => SELLER_CHANNELS.includes(c)) : []
  return list.length ? list : ["email"]
}

export type NotifySellerInput = {
  seller_id: string
  template: SellerTemplate
  data: Record<string, unknown>
  /** Unique per event, e.g. "listing:lrev_123" */
  key: string
  /** Security notices also go to the owner's email, whatever channels the seller chose. */
  always_email?: boolean
}

const notifySellerStep = createStep("notify-seller", async (input: NotifySellerInput, { container }) => {
  const sellers: SellerModuleService = container.resolve(SELLER_MODULE)
  const notifications = container.resolve(Modules.NOTIFICATION)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const seller = await sellers.retrieveSeller(input.seller_id, { relations: ["users"] })
  const owner = (seller.users ?? []).find((u) => u?.role === "owner" && u.status === "active")
  if (!owner) return new StepResponse({ sent: [] as string[], failed: [] as string[] })

  const sent: string[] = []
  const failed: string[] = []
  const chosen = sellerChannels(seller.notification_channels)
  for (const channel of input.always_email && !chosen.includes("email") ? (["email", ...chosen] as SellerChannel[]) : chosen) {
    const to = channel === "email" ? owner.email : owner.phone ? `+91${owner.phone}` : null
    if (!to) continue
    const text = channel === "email" ? null : renderTemplate(input.template, input.data).short
    try {
      await notifications.createNotifications({
        to,
        channel,
        template: input.template,
        data: { ...input.data, ...(text ? { text } : {}) },
        resource_id: input.seller_id,
        resource_type: "seller",
        receiver_id: owner.id,
        trigger_type: input.template,
        idempotency_key: `${input.key}:${channel}`,
      })
      sent.push(channel)
    } catch (e) {
      failed.push(channel)
      logger.warn(`notify-seller: ${input.template} on ${channel} failed: ${(e as Error).message}`)
    }
  }
  return new StepResponse({ sent, failed })
})

export const notifySellerWorkflow = createWorkflow("notify-seller", (input: NotifySellerInput) => {
  return new WorkflowResponse(notifySellerStep(input))
})
