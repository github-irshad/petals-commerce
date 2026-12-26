/*
 * Order update texts for SMS and WhatsApp (#92). Short (one SMS, 160
 * characters, where the link allows), our own words, and nothing personal
 * beyond what the shopper needs: the order number, the courier and its
 * tracking link, a reason in plain words, and a link to the order page
 * (which needs sign-in). Never the address, the amount or item names.
 */

export const ORDER_MESSAGE_TEMPLATES = [
  "order-placed",
  "order-shipped",
  "order-out-for-delivery",
  "order-delivery-failed",
  "order-delivered",
  "order-cancelled",
  "return-requested",
  "return-approved",
  "return-pickup-scheduled",
  "return-received",
  "return-refunded",
] as const
export type OrderMessageTemplate = (typeof ORDER_MESSAGE_TEMPLATES)[number]

/** Why a delivery failed, in the shopper's words (the team's NDR reasons, #91). */
export const DELIVERY_FAILED_WORDS: Record<string, string> = {
  not_home: "no one was home",
  refused: "the parcel was refused",
  wrong_address: "the address looked incomplete",
  unreachable: "your phone wasn't reachable",
  rescheduled: "you asked for another day",
  cod_not_ready: "the cash wasn't ready",
  courier_refused: "the courier couldn't reach your door",
  other: "the courier couldn't finish it",
}

export type OrderMessageData = {
  order_number: string
  url: string
  courier?: string | null
  tracking_url?: string | null
  reason?: string | null
}

const clip = (v: unknown, max: number) => String(v ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max)
// Only https links, ours or the courier's; anything else is left out.
const link = (v: unknown) => (typeof v === "string" && /^(https:\/\/|http:\/\/localhost[:/])[^\s"'<>]{1,300}$/.test(v) ? v : null)

export function renderOrderMessage(template: OrderMessageTemplate, d: OrderMessageData): string {
  const no = `#${clip(d.order_number, 20)}`
  const url = link(d.url) ?? ""
  const courier = d.courier ? clip(d.courier, 30) : null
  const track = link(d.tracking_url)
  const reason = d.reason && d.reason in DELIVERY_FAILED_WORDS ? DELIVERY_FAILED_WORDS[d.reason] : DELIVERY_FAILED_WORDS.other
  switch (template) {
    case "order-placed":
      return `Selected by Mike: order ${no} is confirmed. Track it here: ${url}`
    case "order-shipped":
      return `Your package from order ${no} has shipped${courier ? ` with ${courier}` : ""}. Track it: ${track ?? url}`
    case "order-out-for-delivery":
      return `Your package from order ${no} is out for delivery today. ${url}`
    case "order-delivery-failed":
      return `Couldn't deliver order ${no}: ${reason}. We'll retry. ${url}`
    case "order-delivered":
      return `Your package from order ${no} was delivered. Something not right? ${url}`
    case "order-cancelled":
      return `Part of order ${no} was cancelled. Online payments are refunded. ${url}`
    case "return-requested":
      return `Return requested for order ${no}. We'll tell you when it's approved. ${url}`
    case "return-approved":
      return `Return approved for order ${no}. Pickup booking comes next. ${url}`
    case "return-pickup-scheduled":
      return `Return pickup booked for order ${no}. Keep the item packed. ${url}`
    case "return-received":
      return `Return received for order ${no}. Your refund follows once it's checked. ${url}`
    case "return-refunded":
      return `Your refund for the return from order ${no} is on its way. ${url}`
  }
}
