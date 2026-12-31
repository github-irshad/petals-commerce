import crypto from "node:crypto"
import { config as reconcile } from "../../jobs/reconcile-payments"
import { config as orphans } from "../../jobs/refund-payments-without-order"
import { config as refunds } from "../../jobs/retry-package-refunds"
import { RazorpayClient, toPaise, toRupees, validWebhookSignature, waitBeforeRetry } from "../../modules/payment-razorpay/client"
import RazorpayProviderService from "../../modules/payment-razorpay/service"

describe("Razorpay helpers (#41)", () => {
  it("converts rupees to paise without float drift", () => {
    expect(toPaise(1569.5)).toBe(156950)
    expect(toPaise(0.1 + 0.2)).toBe(30)
    expect(toPaise(1999.99)).toBe(199999)
    expect(toRupees(156950)).toBe(1569.5)
  })

  it("accepts only webhooks signed with our secret over the exact raw body", () => {
    const body = '{"event":"order.paid"}'
    const sig = crypto.createHmac("sha256", "s3cret").update(body).digest("hex")
    expect(validWebhookSignature(body, sig, "s3cret")).toBe(true)
    expect(validWebhookSignature(Buffer.from(body), sig, "s3cret")).toBe(true)
    expect(validWebhookSignature(body + " ", sig, "s3cret")).toBe(false)
    expect(validWebhookSignature(body, sig, "other")).toBe(false)
    expect(validWebhookSignature(body, undefined, "s3cret")).toBe(false)
    expect(validWebhookSignature(body, sig.slice(1), "s3cret")).toBe(false)
    expect(validWebhookSignature(body, sig, "")).toBe(false)
  })

  it("refuses to start without its keys", () => {
    expect(() => RazorpayProviderService.validateOptions({ key_id: "rzp_test_x", key_secret: "y" })).toThrow(/webhook_secret/)
    expect(() => RazorpayProviderService.validateOptions({ key_id: "rzp_test_x", key_secret: "y", webhook_secret: "z" })).not.toThrow()
  })
})

describe("Razorpay's request limit (EC-298)", () => {
  const busy = (headers: Record<string, string> = {}) => jest.spyOn(global, "fetch").mockImplementation(async () => new Response("{}", { status: 429, headers }))
  const client = new RazorpayClient("rzp_test_x", "y")
  beforeEach(() => void jest.spyOn(global, "setTimeout").mockImplementation(((f: () => void) => (f(), 0)) as never))
  afterEach(() => jest.restoreAllMocks())

  it("waits longer each time, never the same for everyone", () => {
    expect([0, 1, 2, 3].map((n) => waitBeforeRetry(n, 0))).toEqual([250, 500, 1000, 2000])
    expect([0, 1, 2, 3].map((n) => waitBeforeRetry(n, 1))).toEqual([500, 1000, 2000, 4000])
  })

  it("gives up after a few tries, and at once when asked to wait too long", async () => {
    const calls = busy()
    await expect(client.getPayment("pay_1")).rejects.toMatchObject({ status: 429 })
    expect(calls).toHaveBeenCalledTimes(5)
    calls.mockRestore()
    const long = busy({ "retry-after": "60" })
    await expect(client.getPayment("pay_1")).rejects.toMatchObject({ status: 429 })
    expect(long).toHaveBeenCalledTimes(1)
  })

  it("asks again only for calls that can't move money twice", async () => {
    const calls = busy()
    await expect(client.refundPayment("pay_1", 100, {})).rejects.toMatchObject({ status: 429 })
    await expect(client.capturePayment("pay_1", 100, "INR")).rejects.toMatchObject({ status: 429 })
    expect(calls).toHaveBeenCalledTimes(2)
    await expect(client.refundPayment("pay_1", 100, {}, "prfd_1")).rejects.toMatchObject({ status: 429 })
    expect(calls).toHaveBeenCalledTimes(7)
  })

  it("never runs two of the jobs that ask Razorpay in the same minute", () => {
    const minutes = (schedule: string) => {
      const m = schedule.split(" ")[0]
      return m.startsWith("*/") ? Array.from({ length: 60 }, (_, i) => i).filter((i) => i % Number(m.slice(2)) === 0) : m.split(",").map(Number)
    }
    const all = [reconcile, orphans, refunds].flatMap((c) => minutes(c.schedule))
    expect(new Set(all).size).toBe(all.length)
  })
})
