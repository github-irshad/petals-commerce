import { NextRequest, NextResponse } from "next/server"
import { forwardedClient } from "@lib/forwarded-client"
import { getSellerToken } from "@lib/seller/session"

/**
 * "Print label and invoice" (#115): passes the seller's own PDF through from
 * GET /seller/v1/orders/:id/documents. The session cookie is HTTP-only, so
 * the browser can't call the backend itself; the backend checks the order is
 * this seller's.
 */
const ORDER_ID = /^order_[A-Za-z0-9]{1,60}$/
const text = (msg: string, status: number) => new NextResponse(msg, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } })

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!ORDER_ID.test(id)) return text("Order not found.", 404)
  const token = await getSellerToken()
  if (!token) return text("Please sign in to Seller Centre again.", 401)
  const base = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
  let res: Response
  try {
    res = await fetch(`${base}/seller/v1/orders/${id}/documents`, {
      headers: { authorization: `Bearer ${token}`, ...(await forwardedClient()) },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    return text("We couldn't get the label. Check your connection and try again.", 502)
  }
  if (!res.ok || !res.body) {
    if (res.status === 401) return text("Your session has ended. Please sign in again.", 401)
    if (res.status === 404) return text("Order not found.", 404)
    if (res.status === 400) return text("The label can be printed once the order is packed, until it is delivered.", 400)
    if (res.status === 429) return text("Too many downloads. Please try again in a minute.", 429)
    return text("We couldn't get the label. Please try again.", 502)
  }
  return new NextResponse(res.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": res.headers.get("content-disposition") ?? 'attachment; filename="label.pdf"',
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  })
}
