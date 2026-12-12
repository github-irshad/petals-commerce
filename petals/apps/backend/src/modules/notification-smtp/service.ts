import { AbstractNotificationProviderService, MedusaError } from "@medusajs/framework/utils"
import type { Logger, ProviderSendNotificationDTO, ProviderSendNotificationResultsDTO } from "@medusajs/framework/types"
import nodemailer, { type Transporter } from "nodemailer"
import { renderTemplate } from "../../lib/notifications/templates"

type Options = {
  host: string
  port: number
  secure?: boolean
  user?: string
  pass?: string
  from: string
}

/**
 * Email through any SMTP service (board #106, ADR-003): local Mailpit in
 * development, any provider's SMTP endpoint in production, chosen by config.
 * The message text comes from our own templates; the data is escaped there.
 */
class SmtpNotificationService extends AbstractNotificationProviderService {
  static identifier = "notification-smtp"
  private transporter: Transporter
  private from: string
  private logger: Logger

  constructor({ logger }: { logger: Logger }, options: Options) {
    super()
    this.logger = logger
    this.from = options.from
    this.transporter = nodemailer.createTransport({
      host: options.host,
      port: options.port,
      secure: options.secure ?? options.port === 465,
      auth: options.user ? { user: options.user, pass: options.pass } : undefined,
      // Every external call has a timeout (CLAUDE.md).
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    })
  }

  static validateOptions(options: Record<string, unknown>) {
    if (!options.host || !options.from) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "SMTP notifications need SMTP_HOST and NOTIFICATION_FROM_EMAIL.")
    }
  }

  async send(notification: ProviderSendNotificationDTO): Promise<ProviderSendNotificationResultsDTO> {
    const message = renderTemplate(notification.template, (notification.data ?? {}) as Record<string, unknown>)
    const info = await this.transporter.sendMail({
      from: notification.from || this.from,
      to: notification.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    })
    this.logger.info(`notification-smtp: sent ${notification.template}`)
    return { id: info.messageId }
  }
}

export default SmtpNotificationService
