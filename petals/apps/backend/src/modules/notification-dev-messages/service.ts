import { AbstractNotificationProviderService, MedusaError } from "@medusajs/framework/utils"
import type { Logger, ProviderSendNotificationDTO, ProviderSendNotificationResultsDTO } from "@medusajs/framework/types"
import { randomUUID } from "node:crypto"

/**
 * The DEV sender for WhatsApp and SMS (#92, ADR-003): stands in for a
 * vendor until one is picked (owner decision 25 Dec 2026). Development and
 * tests only; it refuses to load anywhere else. It logs only the template,
 * the channel and the last 4 digits, never the text (which can hold a
 * sign-in code) or the full number. A vendor's provider replaces it per
 * channel in medusa-config.
 */
class DevMessagesNotificationService extends AbstractNotificationProviderService {
  static identifier = "notification-dev-messages"
  private logger: Logger

  constructor({ logger }: { logger: Logger }) {
    super()
    this.logger = logger
  }

  static validateOptions() {
    if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "The dev WhatsApp/SMS sender runs only in development and tests.")
    }
  }

  async send(n: ProviderSendNotificationDTO): Promise<ProviderSendNotificationResultsDTO> {
    const last4 = String(n.to ?? "").replace(/\D/g, "").slice(-4)
    this.logger.info(`dev-messages: ${n.channel} ${n.template} to ••${last4} (not sent: no vendor yet)`)
    return { id: `dev_${randomUUID()}` }
  }
}

export default DevMessagesNotificationService
