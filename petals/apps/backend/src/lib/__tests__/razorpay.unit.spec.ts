import crypto from "node:crypto"
import { toPaise, toRupees, validWebhookSignature } from "../../modules/payment-razorpay/client"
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
