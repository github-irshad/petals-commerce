import { failureCode, sendWithFallback } from "../messages/channels"
import { ORDER_MESSAGE_TEMPLATES, renderOrderMessage } from "../messages/templates"
import { UpdateMessagePrefs } from "../messages/preferences"

const URL = "https://selectedbymike.in/in/account/orders/details/order_01JFAKEFAKEFAKEFAKEFAKE00"

const fakeContainer = (behaviour: (n: any) => Promise<unknown>) => {
  const calls: any[] = []
  return {
    calls,
    resolve: () => ({ createNotifications: async (n: any) => (calls.push(n), behaviour(n)) }),
  } as any
}

describe("order update texts (#92)", () => {
  it("fit one SMS for every template, with only the order number and link", () => {
    for (const t of ORDER_MESSAGE_TEMPLATES) {
      const text = renderOrderMessage(t, { order_number: "SBM-1042", url: URL, courier: "Delhivery", tracking_url: "https://track.example.com/DL1234567", reason: "not_home" })
      expect(text).toContain("#SBM-1042")
      expect(text.length).toBeLessThanOrEqual(160)
    }
  })

  it("never passes on unsafe links or raw reason codes", () => {
    const t = renderOrderMessage("order-shipped", { order_number: "SBM-1\n<x>", url: "javascript:alert(1)", courier: "DHL", tracking_url: "http://evil.example.com" })
    expect(t).not.toContain("javascript")
    expect(t).not.toContain("evil")
    expect(t).not.toContain("\n")
    expect(renderOrderMessage("order-delivery-failed", { order_number: "SBM-1", url: URL, reason: "made_up" })).toContain("the courier couldn't finish it")
  })

  it("accepts only the whitelisted preference fields", () => {
    expect(UpdateMessagePrefs.safeParse({ order_updates_channel: "sms" }).success).toBe(true)
    expect(UpdateMessagePrefs.safeParse({ order_updates: false }).success).toBe(false)
    expect(UpdateMessagePrefs.safeParse({}).success).toBe(false)
  })
})

describe("sign-in codes over message channels (#92)", () => {
  const env = { ...process.env }
  afterEach(() => {
    process.env = { ...env }
  })

  it("refuses outside development and tests unless a vendor serves the channel, before sending anything", async () => {
    const { otpSender } = require("../otp/sender") as typeof import("../otp/sender")
    const c = fakeContainer(async () => [{ id: "n1" }])
    Object.assign(process.env, { NODE_ENV: "staging", OTP_PROVIDER: "sms" })
    delete process.env.MESSAGE_VENDOR_CHANNELS
    await expect(otpSender().send(c, "+919800000000", "123456")).rejects.toThrow(/no SMS or WhatsApp provider/)
    expect(c.calls).toHaveLength(0)
    process.env.MESSAGE_VENDOR_CHANNELS = "whatsapp"
    await expect(otpSender().send(c, "+919800000000", "123456")).rejects.toThrow(/no SMS or WhatsApp provider/)
    process.env.MESSAGE_VENDOR_CHANNELS = "sms"
    const masked: any[] = []
    const withMask = { resolve: () => ({ createNotifications: async (n: any) => (c.calls.push(n), [{ id: "n1" }]), updateNotifications: async (d: any) => masked.push(d), listNotifications: async () => [] }) } as any
    await otpSender().send(withMask, "+919800000000", "123456")
    expect(c.calls[0].idempotency_key).not.toMatch(/123456|9800000000/)
    expect(masked).toEqual([{ id: "n1", data: { text: "[sign-in code hidden]", provider_template: null } }])
  })
})

describe("message channels (#92)", () => {
  const msg = { to: "+919800000000", template: "order-placed", text: "x", key: "k" }

  it("sends WhatsApp first, falls back to SMS, and records why", async () => {
    const c = fakeContainer(async (n) => {
      if (n.channel === "whatsapp") throw Object.assign(new Error("Could not find a notification provider for channel: whatsapp"), { type: "not_found" })
      return []
    })
    const r = await sendWithFallback(c, "whatsapp", msg, { sms: "DLT-1" })
    expect(r).toEqual({ sent: true, channel: "sms", fell_back: true })
    expect(c.calls.map((n: any) => n.channel)).toEqual(["whatsapp", "sms"])
    expect(c.calls[1].data).toEqual({ text: "x", provider_template: "DLT-1" })
  })

  it("starts with SMS when the shopper chose it, and fails closed when nothing is set up", async () => {
    const c = fakeContainer(async () => {
      throw Object.assign(new Error("Could not find a notification provider for channel: sms"), { type: "not_found" })
    })
    const r = await sendWithFallback(c, "sms", msg)
    expect(r).toEqual({ sent: false, code: "sms:not_configured,whatsapp:not_configured", tried: ["sms", "whatsapp"] })
  })

  it("times out a slow provider and never logs its message", async () => {
    process.env.MESSAGE_SEND_TIMEOUT_MS = "1000"
    const c = fakeContainer((n) => (n.channel === "whatsapp" ? new Promise(() => undefined) : Promise.resolve([])))
    const r = await sendWithFallback(c, "whatsapp", msg)
    expect(r).toMatchObject({ sent: true, channel: "sms", fell_back: true })
    expect(failureCode(Object.assign(new Error("bad +919800000000"), { code: "E+91 98" }))).not.toContain("+")
    delete process.env.MESSAGE_SEND_TIMEOUT_MS
  })
})
