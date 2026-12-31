import crypto from "node:crypto"

/*
 * The few Razorpay REST calls we need (Orders API), with plain fetch: no
 * vendor SDK in our code (ADR-003). Every call has a timeout.
 * https://razorpay.com/docs/api/
 */

export const RAZORPAY_API = "https://api.razorpay.com/v1"
const TIMEOUT_MS = 10_000

export type RazorpayOrder = {
  id: string
  entity: "order"
  amount: number
  amount_paid: number
  currency: string
  receipt: string | null
  status: "created" | "attempted" | "paid"
  notes?: Record<string, string> | []
}

export type RazorpayPayment = {
  id: string
  entity: "payment"
  amount: number
  currency: string
  status: "created" | "authorized" | "captured" | "refunded" | "failed"
  order_id: string | null
  method?: string
  captured?: boolean
  /** Paise already refunded. */
  amount_refunded?: number
  refund_status?: "partial" | "full" | null
  /** Unix seconds. */
  created_at?: number
  error_description?: string | null
}

export type RazorpayRefund = { id: string; entity: "refund"; amount: number; payment_id: string; status: string; receipt?: string | null; notes?: Record<string, string> | [] }

export class RazorpayError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

export class RazorpayClient {
  constructor(
    private readonly keyId: string,
    private readonly keySecret: string
  ) {}

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${RAZORPAY_API}${path}`, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64")}`,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    const data = (await res.json().catch(() => ({}))) as { error?: { description?: string } } & T
    if (!res.ok) throw new RazorpayError(data?.error?.description || `Razorpay answered ${res.status}`, res.status)
    return data
  }

  createOrder(input: { amount: number; currency: string; receipt: string; notes: Record<string, string> }) {
    // payment_capture: 1 = Razorpay captures as soon as the shopper pays (lifecycles §5).
    return this.call<RazorpayOrder>("POST", "/orders", { ...input, payment_capture: 1 })
  }

  getOrder(orderId: string) {
    return this.call<RazorpayOrder>("GET", `/orders/${encodeURIComponent(orderId)}`)
  }

  listOrderPayments(orderId: string) {
    return this.call<{ items: RazorpayPayment[] }>("GET", `/orders/${encodeURIComponent(orderId)}/payments`)
  }

  getPayment(paymentId: string) {
    return this.call<RazorpayPayment>("GET", `/payments/${encodeURIComponent(paymentId)}`)
  }

  /** Payments created between `from` and `to` (unix seconds), newest first, at most 100 a page. */
  listPayments(input: { from: number; to: number; count: number; skip: number }) {
    const q = new URLSearchParams({ from: String(input.from), to: String(input.to), count: String(input.count), skip: String(input.skip) })
    return this.call<{ items: RazorpayPayment[] }>("GET", `/payments?${q}`)
  }

  capturePayment(paymentId: string, amount: number, currency: string) {
    return this.call<RazorpayPayment>("POST", `/payments/${encodeURIComponent(paymentId)}/capture`, { amount, currency })
  }

  refundPayment(paymentId: string, amount: number, notes: Record<string, string>, receipt?: string) {
    return this.call<RazorpayRefund>("POST", `/payments/${encodeURIComponent(paymentId)}/refund`, { amount, notes, ...(receipt ? { receipt } : {}) })
  }

  getRefund(refundId: string) {
    return this.call<RazorpayRefund>("GET", `/refunds/${encodeURIComponent(refundId)}`)
  }

  /** The payment's refunds (newest first, up to 100): used to tell whether a refund with our receipt already went through. */
  listRefunds(paymentId: string) {
    return this.call<{ items: RazorpayRefund[] }>("GET", `/payments/${encodeURIComponent(paymentId)}/refunds?count=100`)
  }
}

/** Webhook signature: hex HMAC-SHA256 of the raw body with the webhook secret, compared in constant time. */
export function validWebhookSignature(rawBody: string | Buffer, signature: string | undefined, secret: string): boolean {
  if (!signature || !secret) return false
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex")
  const a = Buffer.from(expected, "utf8")
  const b = Buffer.from(String(signature), "utf8")
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

/**
 * Which deployment made a Razorpay order (#208), kept in the order's notes.
 * Development, staging and production can share one Razorpay account (test
 * keys), so the payment check refunds only orders carrying its own tag.
 * PAYMENT_DEPLOYMENT_TAG if set, else derived from the database URL (one
 * per deployment); a hash, so nothing about the database is revealed.
 */
export function deploymentTag(env: NodeJS.ProcessEnv = process.env): string {
  const set = env.PAYMENT_DEPLOYMENT_TAG?.trim()
  if (set) return set.slice(0, 40)
  return crypto.createHash("sha256").update(`sbm-payments:${env.DATABASE_URL ?? ""}`).digest("hex").slice(0, 16)
}

/** Rupees (Medusa amounts) to paise (Razorpay amounts). */
export const toPaise = (rupees: number) => Math.round(rupees * 100)
export const toRupees = (paise: number) => paise / 100
