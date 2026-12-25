import { NextRequest, NextResponse } from "next/server"
import { getAuthHeaders } from "@lib/data/cookies"
import { forwardedClient } from "@lib/forwarded-client"

/**
 * "Download GST invoice" on the order page (#90): passes the signed-in
 * shopper's own invoice PDF through from GET
 * /store/v1/orders/:id/packages/:packageId/invoice. The session cookie is
 * HTTP-only, so the browser can't call the backend itself; the backend
 * checks the order and package are this shopper's.
 */
const ORDER_ID = /^order_[A-Za-z0-9]{1,60}$/
const text = (msg: string, status: number) => new NextResponse(msg, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } })

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; packageId: string }> }) {
  const { id, packageId } = await params
  if (!ORDER_ID.test(id) || !ORDER_ID.test(packageId)) return text("Invoice not found.", 404)
  const auth = await getAuthHeaders()
  if (!("authorization" in auth)) return text("Please sign in to download your invoice.", 401)
  const base = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
  let res: Response
  try {
    res = await fetch(`${base}/store/v1/orders/${id}/packages/${packageId}/invoice`, {
      headers: { "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "", ...auth, ...(await forwardedClient()) },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    return text("We couldn't get your invoice. Check your connection and try again.", 502)
  }
  if (!res.ok || !res.body) {
    if (res.status === 401) return text("Your session has expired. Please sign in again.", 401)
    if (res.status === 404) return text("There's no invoice for this package yet. It is issued when the package ships.", 404)
    if (res.status === 429) return text("Too many downloads. Please try again in a minute.", 429)
    return text("We couldn't get your invoice. Please try again.", 502)
  }
  return new NextResponse(res.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": res.headers.get("content-disposition") ?? 'attachment; filename="invoice.pdf"',
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  })
}
