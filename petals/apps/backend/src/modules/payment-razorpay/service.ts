import { AbstractPaymentProvider, BigNumber, MedusaError, PaymentActions } from "@medusajs/framework/utils"
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  Logger,
  PaymentSessionStatus,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import { deploymentTag, RazorpayClient, toPaise, toRupees, validWebhookSignature, type RazorpayPayment } from "./client"
import { REFUND_FAILED_AT_PROVIDER } from "../../lib/refund-status"
import { toProviderRefund } from "./refunds"

export type RazorpayOptions = { key_id?: string; key_secret?: string; webhook_secret?: string }

/** What we keep on the payment session. Written only by this provider, never by the shopper. */
type SessionData = {
  razorpay_order_id: string
  razorpay_payment_id?: string
  /** Public key the storefront's Razorpay Checkout needs. */
  key_id: string
  /** Paise. */
  amount: number
  currency: string
  session_id: string
}

const num = (v: unknown) => Number(new BigNumber(v as never).numeric)
const unavailable = () => new MedusaError(MedusaError.Types.NOT_ALLOWED, "Online payment isn't available right now. Please try again in a few minutes.")
const noWebhook = (action: WebhookActionResult["action"] = PaymentActions.NOT_SUPPORTED): WebhookActionResult => ({ action, data: { session_id: "", amount: new BigNumber(0) } })

/**
 * Razorpay (board #41, ADR-003): UPI, cards and net banking through
 * Razorpay Checkout, captured as soon as the shopper pays (lifecycles §5).
 *
 * Nothing the browser says is taken as proof of payment. Authorising a
 * session asks Razorpay which payments its order has and checks the amount
 * and currency; webhooks are signature-checked and only tell Medusa which
 * session to look at. Medusa then authorises (through this check), captures
 * once and places the order once, under a lock on the cart (#42).
 */
class RazorpayProviderService extends AbstractPaymentProvider<RazorpayOptions> {
  static identifier = "razorpay"

  protected logger_: Logger
  protected options_: RazorpayOptions
  protected client_: RazorpayClient

  static validateOptions(options: Record<string, unknown>) {
    for (const k of ["key_id", "key_secret", "webhook_secret"]) {
      if (typeof options[k] !== "string" || !(options[k] as string).trim()) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `Razorpay: option ${k} is required (RAZORPAY_${k.toUpperCase()}).`)
      }
    }
  }

  constructor(container: { logger: Logger }, options: RazorpayOptions) {
    super(container, options)
    this.logger_ = container.logger
    this.options_ = options
    this.client_ = new RazorpayClient(String(options.key_id), String(options.key_secret))
  }

  private async newOrder(sessionId: string, amount: number, currency: string): Promise<SessionData> {
    if (currency.toLowerCase() !== "inr") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Online payment is in rupees only.")
    const paise = toPaise(amount)
    if (paise < 100) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The amount to pay must be at least ₹1.")
    try {
      const order = await this.client_.createOrder({ amount: paise, currency: "INR", receipt: sessionId.slice(0, 40), notes: { session_id: sessionId, shop: deploymentTag() } })
      return { razorpay_order_id: order.id, key_id: String(this.options_.key_id), amount: order.amount, currency: order.currency, session_id: sessionId }
    } catch (e) {
      this.logger_.error(`Razorpay order for ${sessionId} failed: ${(e as Error).message}`)
      throw unavailable()
    }
  }

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    const sessionId = String((input.data as { session_id?: unknown } | undefined)?.session_id ?? "")
    if (!sessionId) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Payment session missing.")
    // Only what we return is stored: nothing the shopper sent with the session is kept.
    const data = await this.newOrder(sessionId, num(input.amount), input.currency_code)
    return { id: data.razorpay_order_id, data }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    const current = input.data as SessionData | undefined
    if (!current?.razorpay_order_id || !current.session_id) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Payment session missing.")
    // A Razorpay order's amount can't change: a new total gets a new order.
    if (toPaise(num(input.amount)) === current.amount && input.currency_code.toLowerCase() === current.currency.toLowerCase()) return { data: current }
    return { data: await this.newOrder(current.session_id, num(input.amount), input.currency_code) }
  }

  /** The order's payment that settles it, from Razorpay itself. */
  private async settled(data: SessionData): Promise<{ status: PaymentSessionStatus; payment?: RazorpayPayment }> {
    const { items } = await this.client_.listOrderPayments(data.razorpay_order_id)
    const valid = (p: RazorpayPayment) => p.order_id === data.razorpay_order_id && p.amount === data.amount && p.currency === data.currency
    const captured = items.find((p) => p.status === "captured" && valid(p))
    if (captured) return { status: "captured", payment: captured }
    const authorized = items.find((p) => p.status === "authorized" && valid(p))
    if (authorized) return { status: "authorized", payment: authorized }
    // Failed attempts leave it pending: the shopper can pay again on the same Razorpay order.
    return { status: "pending" }
  }

  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const data = input.data as SessionData | undefined
    if (!data?.razorpay_order_id) return { status: "error", data: input.data ?? {} }
    try {
      const { status, payment } = await this.settled(data)
      return { status, data: { ...data, ...(payment ? { razorpay_payment_id: payment.id } : {}) } }
    } catch (e) {
      this.logger_.error(`Razorpay check for ${data.razorpay_order_id} failed: ${(e as Error).message}`)
      return { status: "pending", data }
    }
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const data = input.data as SessionData | undefined
    if (!data?.razorpay_order_id) return { status: "error" }
    const { status, payment } = await this.settled(data)
    return { status, data: { ...data, ...(payment ? { razorpay_payment_id: payment.id } : {}) } }
  }

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const data = input.data as SessionData | undefined
    if (!data?.razorpay_payment_id) throw new MedusaError(MedusaError.Types.INVALID_DATA, "No Razorpay payment to capture.")
    const payment = await this.client_.getPayment(data.razorpay_payment_id)
    if (payment.status === "captured") return { data }
    if (payment.status !== "authorized") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Razorpay payment is ${payment.status}, not authorised.`)
    await this.client_.capturePayment(payment.id, payment.amount, payment.currency)
    return { data }
  }

  /** True only when Razorpay says this payment, of exactly this amount, has been refunded in full. */
  private async allReturned(paymentId: string, paise: number): Promise<boolean> {
    try {
      const payment = await this.client_.getPayment(paymentId)
      return payment.amount === paise && payment.amount_refunded === payment.amount
    } catch {
      return false
    }
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const data = input.data as SessionData | undefined
    if (!data?.razorpay_payment_id) throw new MedusaError(MedusaError.Types.INVALID_DATA, "No Razorpay payment to refund.")
    // Razorpay has no idempotency header for refunds: Medusa's idempotency key (our package_refund id
    // for package refunds) goes in as the receipt, and a refund already made with that receipt (a retry
    // after a timeout or a lost answer) is treated as done instead of being sent again (#44).
    // The answer keeps Razorpay's status: accepted isn't paid yet (EC-297, src/lib/order-care/refunds.ts).
    const receipt = String(input.context?.idempotency_key ?? "").slice(0, 40) || undefined
    if (receipt) {
      const { items } = await this.client_.listRefunds(data.razorpay_payment_id)
      const made = (items ?? []).filter((r) => r.receipt === receipt)
      const done = made.find((r) => r.status !== "failed")
      if (done) return { data: { ...data, last_refund: toProviderRefund(done) } }
      // Razorpay never takes a receipt twice: the caller has to come back with a new key.
      if (made.length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, REFUND_FAILED_AT_PROVIDER)
    }
    const paise = toPaise(num(input.amount))
    let refund: Awaited<ReturnType<RazorpayClient["refundPayment"]>>
    try {
      refund = await this.client_.refundPayment(data.razorpay_payment_id, paise, { session_id: String(data.session_id ?? ""), ...(receipt ? { refund_key: receipt } : {}) }, receipt)
    } catch (e) {
      // Medusa's own refund, when an order can't be placed, has a new key (its refund id)
      // on every try. If the money all went back and only the answer was lost, it is done: otherwise the bag would
      // count as paid for ever and couldn't be paid again. Package refunds have our own keys and never come here.
      if ((!receipt || receipt.startsWith("ref_")) && (await this.allReturned(data.razorpay_payment_id, paise))) return { data }
      throw e
    }
    return { data: { ...data, last_refund: { ...toProviderRefund(refund), receipt: receipt ?? null } } }
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    // Razorpay orders can't be cancelled; an authorised payment that is never captured is refunded by Razorpay.
    return { data: input.data ?? {} }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    return { data: input.data ?? {} }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    return { data: input.data ?? {} }
  }

  /**
   * POST /hooks/payment/razorpay_razorpay. Signature-checked on the raw body.
   * payment.failed needs nothing from Medusa (the shopper can pay again), so
   * it isn't passed on: Medusa would otherwise try to place the order.
   * The event only names the session; Medusa then authorises it through
   * authorizePayment (which asks Razorpay), so a replayed or reordered event
   * changes nothing.
   */
  async getWebhookActionAndData(payload: ProviderWebhookPayload["payload"]): Promise<WebhookActionResult> {
    const signature = (payload.headers?.["x-razorpay-signature"] ?? payload.headers?.["X-Razorpay-Signature"]) as string | undefined
    if (!validWebhookSignature(payload.rawData ?? "", signature, String(this.options_.webhook_secret))) {
      this.logger_.warn("Razorpay webhook with a bad signature ignored.")
      return noWebhook(PaymentActions.FAILED)
    }
    const body = payload.data as { event?: string; payload?: { payment?: { entity?: RazorpayPayment }; order?: { entity?: { id?: string } } } }
    const orderId = body.payload?.order?.entity?.id ?? body.payload?.payment?.entity?.order_id
    const action =
      body.event === "order.paid" || body.event === "payment.captured"
        ? PaymentActions.SUCCESSFUL
        : body.event === "payment.authorized"
          ? PaymentActions.AUTHORIZED
          : null
    if (!action || !orderId) return noWebhook()
    try {
      const order = await this.client_.getOrder(orderId)
      const sessionId = !Array.isArray(order.notes) ? order.notes?.session_id : undefined
      if (!sessionId) return noWebhook()
      return { action, data: { session_id: sessionId, amount: new BigNumber(toRupees(order.amount)) } }
    } catch (e) {
      this.logger_.error(`Razorpay webhook for ${orderId}: ${(e as Error).message}`)
      // Logged by Medusa's webhook subscriber; Razorpay also resends events that fail.
      throw e
    }
  }
}

export default RazorpayProviderService
