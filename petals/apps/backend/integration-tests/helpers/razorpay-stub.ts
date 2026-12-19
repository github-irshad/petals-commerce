/*
 * A stand-in for Razorpay's REST API (api.razorpay.com) for integration
 * tests (#41, #42). Medusa runs in the test's process, so stubbing fetch
 * here answers the provider's calls; anything else goes through.
 * Orders and their payments live in `rzp`; the test decides what was paid.
 */
export type RzpPayment = { id: string; amount: number; currency: string; status: string; order_id: string }
export const rzp = { orders: new Map<string, { id: string; amount: number; currency: string; notes: Record<string, string>; receipt: string }>(), payments: new Map<string, RzpPayment[]>(), calls: [] as string[], refunds: [] as number[] }
let seq = 0
const realFetch = global.fetch
export function stubRazorpay() {
  rzp.orders.clear()
  rzp.payments.clear()
  rzp.calls = []
  rzp.refunds = []
  jest.spyOn(global, "fetch").mockImplementation(async (input: any, init?: any) => {
    const url = String(input?.url ?? input)
    if (!url.startsWith("https://api.razorpay.com/v1")) return realFetch(input, init)
    const path = url.slice("https://api.razorpay.com/v1".length)
    const method = init?.method ?? "GET"
    rzp.calls.push(`${method} ${path}`)
    expect(init?.headers?.authorization).toBe(`Basic ${Buffer.from("rzp_test_dummy:dummy-secret").toString("base64")}`)
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
    if (method === "POST" && path === "/orders") {
      const body = JSON.parse(init.body)
      expect(body.payment_capture).toBe(1)
      const order = { id: `order_T${++seq}`, entity: "order", amount: body.amount, amount_paid: 0, currency: body.currency, notes: body.notes, receipt: body.receipt, status: "created" }
      rzp.orders.set(order.id, order)
      return json(200, order)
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
    m = path.match(/^\/payments\/([^/]+)\/refund$/)
    if (m && method === "POST") {
      rzp.refunds.push(JSON.parse(init.body).amount)
      return json(200, { id: `rfnd_T${++seq}`, entity: "refund", amount: JSON.parse(init.body).amount, payment_id: m[1], status: "processed" })
    }
    return json(400, { error: { description: `unexpected ${method} ${path}` } })
  })
}
export const pay = (orderId: string, status: string, amount?: number) => {
  const order = rzp.orders.get(orderId)!
  const list = rzp.payments.get(orderId) ?? []
  list.push({ id: `pay_T${++seq}`, amount: amount ?? order.amount, currency: "INR", status, order_id: orderId })
  rzp.payments.set(orderId, list)
}

