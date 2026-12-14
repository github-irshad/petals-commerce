import { NextRequest, NextResponse } from "next/server"
import { forwardedClient } from "@lib/forwarded-client"

/**
 * "View full report" on the product page (#151): streams the lab report PDF
 * from GET /store/v1/products/:id/lab-report/file. A plain link can't send
 * the publishable key, so the storefront adds it here. The backend checks
 * the product is published in this storefront's channel and rate-limits.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^prod_[A-Za-z0-9]{10,40}$/.test(id)) return new NextResponse("Not found", { status: 404 })
  const base = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
  let res: Response
  try {
    res = await fetch(`${base}/store/v1/products/${id}/lab-report/file`, {
      // The visitor's IP goes along so the backend's rate limit counts per visitor, not per storefront server.
      headers: { "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "", ...(await forwardedClient()) },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    return new NextResponse("The report is unavailable right now. Please try again.", { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8" } })
  }
  if (!res.ok || !res.body) {
    const msg = res.status === 404 ? "This product has no lab report." : "The report is unavailable right now. Please try again."
    return new NextResponse(msg, { status: res.status === 404 ? 404 : 502, headers: { "Content-Type": "text/plain; charset=utf-8" } })
  }
  return new NextResponse(res.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": res.headers.get("content-disposition") ?? "inline",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=300",
    },
  })
}
