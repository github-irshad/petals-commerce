import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import type { ProviderWebhookPayload } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, PaymentWebhookEvents } from "@medusajs/framework/utils"
import { settleRefundFromProvider } from "../lib/order-care/refund-settle"
import { settleOrphanFromProvider } from "../lib/payment-orphans"
import { refundSources } from "../lib/refund-sources"

/**
 * The provider's messages about refunds (EC-297): paid out, or failed after
 * it was accepted. Medusa's own webhook subscriber ignores them. The message
 * is signature-checked and only says which refund to look at; the provider is
 * then asked how it stands, so a repeated or late message changes nothing.
 */
export default async function paymentRefundWebhook({ event, container }: SubscriberArgs<ProviderWebhookPayload>) {
  const { provider, payload } = event.data
  const source = refundSources().find((s) => s.providerId === `pp_${provider}` || s.providerId === provider)
  if (!source) return
  // The event bus may have turned the raw body into JSON.
  const raw = payload.rawData as unknown as string | Buffer | { type?: string; data?: number[] }
  const rawData = typeof raw === "string" || Buffer.isBuffer(raw) ? raw : Buffer.from(raw?.data ?? [])
  const named = source.fromWebhook({ rawData, headers: payload.headers ?? {} })
  if (!named) return
  const known = (await settleRefundFromProvider(container, source, named)) || (await settleOrphanFromProvider(container, source, named))
  if (!known && named.status === "failed") {
    container.resolve(ContainerRegistrationKeys.LOGGER).error(`${source.provider} says refund ${named.id} on payment ${named.payment_id} failed, and it is on no refund list of ours. Check it in the provider's dashboard.`)
  }
}

export const config: SubscriberConfig = { event: PaymentWebhookEvents.WebhookReceived, context: { subscriberId: "payment-refund-webhook" } }
