import { NextRequest, NextResponse } from "next/server"
import { forwardedClient } from "@lib/forwarded-client"
import { getSellerToken } from "@lib/seller/session"

/** GET /api/seller/payouts/:id/statement: passes the seller's own payout statement through as CSV (#121). */
const text = (msg: string, status: number) => new NextResponse(msg, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } })

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^payo_[A-Za-z0-9]{1,60}$/.test(id)) return text("We couldn't find this statement.", 404)
  const token = await getSellerToken()
  if (!token) return text("Your session has ended. Please sign in again.", 401)
  const base = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
  let res: Response
  try {
    res = await fetch(`${base}/seller/v1/payouts/${id}/statement`, {
      headers: { authorization: `Bearer ${token}`, ...(await forwardedClient()) },
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    return text("We couldn't reach Seller Centre. Please try again.", 502)
  }
  if (!res.ok || !res.body) {
    if (res.status === 401) return text("Your session has ended. Please sign in again.", 401)
    if (res.status === 404) return text("We couldn't find this statement.", 404)
    if (res.status === 429) return text("Too many downloads. Please try again in a minute.", 429)
    return text("We couldn't make the statement. Please try again.", 502)
  }
  return new NextResponse(res.body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": res.headers.get("content-disposition") ?? 'attachment; filename="payout.csv"',
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  })
}
