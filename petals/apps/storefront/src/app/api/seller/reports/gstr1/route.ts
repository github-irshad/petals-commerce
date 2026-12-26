import { NextRequest, NextResponse } from "next/server"
import { forwardedClient } from "@lib/forwarded-client"
import { getSellerToken } from "@lib/seller/session"

/** GET /api/seller/reports/gstr1?month=&table=: passes one of the seller's GSTR-1 tables through as CSV (#124). */
const text = (msg: string, status: number) => new NextResponse(msg, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } })

export async function GET(req: NextRequest) {
  const month = req.nextUrl.searchParams.get("month") ?? ""
  const table = req.nextUrl.searchParams.get("table") ?? ""
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || !/^[a-z0-9_]{2,10}$/.test(table)) return text("Choose a month and a report.", 400)
  const token = await getSellerToken()
  if (!token) return text("Your session has ended. Please sign in again.", 401)
  const base = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
  let res: Response
  try {
    res = await fetch(`${base}/seller/v1/reports/gstr1/file?month=${month}&table=${table}`, {
      headers: { authorization: `Bearer ${token}`, ...(await forwardedClient()) },
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    return text("We couldn't reach Seller Centre. Please try again.", 502)
  }
  if (!res.ok || !res.body) {
    if (res.status === 401) return text("Your session has ended. Please sign in again.", 401)
    if (res.status === 400) return text("Choose a month and a report.", 400)
    if (res.status === 429) return text("Too many downloads. Please try again in a minute.", 429)
    return text("We couldn't make the report. Please try again.", 502)
  }
  return new NextResponse(res.body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": res.headers.get("content-disposition") ?? 'attachment; filename="gstr1.csv"',
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  })
}
