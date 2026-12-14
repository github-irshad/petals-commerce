import { NextRequest, NextResponse } from "next/server"
import { forwardedClient } from "@lib/forwarded-client"
import { getSellerToken } from "@lib/seller/session"

/** GET /api/seller/products/import/template?category_id=: downloads the category's CSV template (#111). */
export async function GET(req: NextRequest) {
  const categoryId = req.nextUrl.searchParams.get("category_id") ?? ""
  if (!/^pcat_[A-Za-z0-9]{10,40}$/.test(categoryId)) return new NextResponse("Choose a category.", { status: 400 })
  const token = await getSellerToken()
  if (!token) return new NextResponse("Your session has ended. Please sign in again.", { status: 401 })
  const base = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
  try {
    const res = await fetch(`${base}/seller/v1/products/import/template?category_id=${categoryId}`, {
      headers: { authorization: `Bearer ${token}`, ...(await forwardedClient()) },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) return new NextResponse("We couldn't make the template. Please try again.", { status: res.status === 401 ? 401 : 502 })
    return new NextResponse(await res.text(), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": res.headers.get("content-disposition") ?? 'attachment; filename="products.csv"',
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    })
  } catch {
    return new NextResponse("We couldn't reach Seller Centre. Please try again.", { status: 502 })
  }
}
