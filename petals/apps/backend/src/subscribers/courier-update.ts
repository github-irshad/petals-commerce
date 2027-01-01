import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { applyCourierUpdate, COURIER_UPDATE_EVENT, type CourierUpdate } from "../lib/shipping/courier-updates"

/** A booking provider's tracking message (EC-309), applied after the webhook has answered. */
export default async function courierUpdate({ event, container }: SubscriberArgs<CourierUpdate>) {
  try {
    await applyCourierUpdate(container, event.data)
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).error(`courier-update ${event.data?.provider}: ${(e as Error).message}. The next message repeats this step.`)
  }
}

export const config: SubscriberConfig = { event: COURIER_UPDATE_EVENT, context: { subscriberId: "courier-update" } }
