import crypto from "node:crypto"

/*
 * A stand-in for Razorpay's REST API (api.razorpay.com) for integration
 * tests (#41, #42). Medusa runs in the test's process, so stubbing fetch
 * here answers the provider's calls; anything else goes through.
 * Orders and their payments live in `rzp`; the test decides what was paid.
 */
export type RzpPayment = { id: string; amount: number; currency: string; status: string; order_id: string; amount_refunded: number; created_at: number }
export const rzp = { orders: new Map<string, { id: string; amount: number; currency: string; notes: Record<string, string>; receipt: string }>(), payments: new Map<string, RzpPayment[]>(), calls: [] as string[], refunds: [] as number[], refundStatus: "processed", tooMany: 0, broken: null as null | { status: number; times: number }, failRefunds: 0, timeoutAfterRefund: 0, downAfterTimeout: 0, refundRows: new Map<string, { id: string; amount: number; receipt: string | null; status: string }[]>() }
let seq = 0
const realFetch = global.fetch
export function stubRazorpay() {
  rzp.orders.clear()
  rzp.payments.clear()
  rzp.calls = []
  rzp.refunds = []
  rzp.refundStatus = "processed"
  rzp.tooMany = 0
  rzp.broken = null
  rzp.failRefunds = 0
  rzp.timeoutAfterRefund = 0
  rzp.downAfterTimeout = 0
  rzp.refundRows.clear()
  jest.spyOn(global, "fetch").mockImplementation(async (input: any, init?: any) => {
    const url = String(input?.url ?? input)
    if (!url.startsWith("https://api.razorpay.com/v1")) return realFetch(input, init)
    const path = url.slice("https://api.razorpay.com/v1".length)
    const method = init?.method ?? "GET"
    rzp.calls.push(`${method} ${path}`)
    expect(init?.headers?.authorization).toBe(`Basic ${Buffer.from("rzp_test_dummy:dummy-secret").toString("base64")}`)
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
    if (rzp.broken && rzp.broken.times > 0) {
      rzp.broken.times--
      return json(rzp.broken.status, { error: { description: "BAD_REQUEST_ERROR from Razorpay" } })
    }
    if (rzp.tooMany > 0) {
      rzp.tooMany--
      return json(429, { error: { description: "Too many requests" } })
    }
    if (method === "POST" && path === "/orders") {
      const body = JSON.parse(init.body)
      expect(body.payment_capture).toBe(1)
      const order = { id: `order_T${++seq}`, entity: "order", amount: body.amount, amount_paid: 0, currency: body.currency, notes: body.notes, receipt: body.receipt, status: "created" }
      rzp.orders.set(order.id, order)
      return json(200, order)
    }
    if (method === "GET" && path.startsWith("/payments?")) {
      const q = new URLSearchParams(path.slice("/payments?".length))
      expect(Number(q.get("count"))).toBeLessThanOrEqual(100)
      const all = [...rzp.payments.values()].flat().filter((p) => p.created_at >= Number(q.get("from")) && p.created_at <= Number(q.get("to"))).sort((a, b) => b.created_at - a.created_at)
      const skip = Number(q.get("skip") ?? 0)
      return json(200, { entity: "collection", items: all.slice(skip, skip + Number(q.get("count") ?? 10)) })
    }
    let m = path.match(/^\/orders\/([^/]+)\/payments$/)
    if (m) return json(200, { entity: "collection", items: rzp.payments.get(m[1]) ?? [] })
    m = path.match(/^\/orders\/([^/]+)$/)
    if (m) return rzp.orders.has(m[1]) ? json(200, rzp.orders.get(m[1])) : json(400, { error: { description: "not found" } })
    m = path.match(/^\/payments\/([^/]+)$/)
    if (m) {
      const p = [...rzp.payments.values()].flat().find((x) => x.id === m![1])
      return p ? json(200, p) : json(400, { error: { description: "not found" } })
    }
    m = path.match(/^\/payments\/([^/]+)\/refunds(\?.*)?$/)
    if (m && method === "GET") return json(200, { entity: "collection", items: [...(rzp.refundRows.get(m[1]) ?? [])].reverse() })
    m = path.match(/^\/refunds\/([^/]+)$/)
    if (m && method === "GET") {
      const r = [...rzp.refundRows.values()].flat().find((x) => x.id === m![1])
      return r ? json(200, r) : json(400, { error: { description: "not found" } })
    }
    m = path.match(/^\/payments\/([^/]+)\/refund$/)
    if (m && method === "POST") {
      const body = JSON.parse(init.body)
      const p = [...rzp.payments.values()].flat().find((x) => x.id === m![1])
      if (!p) return json(400, { error: { description: "not found" } })
      if (rzp.failRefunds > 0) {
        rzp.failRefunds--
        return json(502, { error: { description: "Razorpay is having trouble" } })
      }
      // Like Razorpay: a receipt is never taken twice on a payment, not even after that refund failed.
      if (body.receipt && (rzp.refundRows.get(m[1]) ?? []).some((r) => r.receipt === body.receipt)) return json(400, { error: { description: "Duplicate receipt" } })
      // Like Razorpay: never more than what is left to refund.
      if (body.amount > p.amount - p.amount_refunded) return json(400, { error: { description: "The total refund amount is greater than the refund payment amount" } })
      p.amount_refunded += body.amount
      if (p.amount_refunded === p.amount) p.status = "refunded"
      rzp.refunds.push(body.amount)
      const refund = { id: `rfnd_T${++seq}`, entity: "refund", amount: body.amount, payment_id: m[1], status: rzp.refundStatus, receipt: body.receipt ?? null, notes: body.notes ?? {} }
      rzp.refundRows.set(m[1], [...(rzp.refundRows.get(m[1]) ?? []), refund])
      // The refund went through, but the answer never arrives (our 10 s timeout).
      if (rzp.timeoutAfterRefund > 0) {
        rzp.timeoutAfterRefund--
        if (rzp.downAfterTimeout) rzp.broken = { status: 502, times: rzp.downAfterTimeout }
        throw new DOMException("The operation was aborted due to timeout", "TimeoutError")
      }
      return json(200, refund)
    }
    return json(400, { error: { description: `unexpected ${method} ${path}` } })
  })
}
export const pay = (orderId: string, status: string, amount?: number) => {
  const order = rzp.orders.get(orderId)!
  const list = rzp.payments.get(orderId) ?? []
  list.push({ id: `pay_T${++seq}`, amount: amount ?? order.amount, currency: "INR", status, order_id: orderId, amount_refunded: 0, created_at: Math.floor(Date.now() / 1000) - 1 })
  rzp.payments.set(orderId, list)
}

/** Razorpay pays an accepted refund, or fails it: then the money is back on the payment. */
export const finishRefund = (refundId: string, status: "processed" | "failed") => {
  for (const [paymentId, rows] of rzp.refundRows) {
    const r = rows.find((x) => x.id === refundId)
    if (!r) continue
    r.status = status
    const p = [...rzp.payments.values()].flat().find((x) => x.id === paymentId)!
    if (status === "failed") {
      p.amount_refunded -= r.amount
      p.status = "captured"
    }
  }
}
export const lastRefund = () => [...rzp.refundRows.values()].flat().at(-1)!
/** Razorpay's signed message about a refund, as its webhook sends it. */
export const refundMessage = (refundId: string, status: "processed" | "failed", secret = "dummy-webhook-secret") => {
  const [payment_id, rows] = [...rzp.refundRows].find(([, r]) => r.some((x) => x.id === refundId))!
  const body = JSON.stringify({ event: `refund.${status}`, payload: { refund: { entity: { ...rows.find((x) => x.id === refundId), payment_id, status } } } })
  return { body, headers: { "content-type": "application/json", "x-razorpay-signature": crypto.createHmac("sha256", secret).update(body).digest("hex") } }
}
