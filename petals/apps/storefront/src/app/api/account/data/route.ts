import { getAuthHeaders } from "@lib/data/cookies"
import { forwardedClient } from "@lib/forwarded-client"
import { NextResponse } from "next/server"

/**
 * Download my data (board #39): passes the signed-in shopper's own export
 * through as a JSON file. The session cookie is HTTP-only, so the browser
 * can't call the backend itself.
 */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"

export async function GET() {
  const auth = await getAuthHeaders()
  if (!("authorization" in auth)) {
    return NextResponse.json({ message: "Please sign in to download your data." }, { status: 401 })
  }
  try {
    const res = await fetch(`${BASE}/store/v1/account/data`, {
      headers: { "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "", ...auth, ...(await forwardedClient()) },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) {
      const msg = res.status === 429 ? "Too many downloads. Please try again in an hour." : "We couldn't prepare your data. Please try again."
      return NextResponse.json({ message: msg }, { status: res.status === 429 ? 429 : 502 })
    }
    return new NextResponse(await res.text(), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": res.headers.get("content-disposition") ?? 'attachment; filename="selected-by-mike-my-data.json"',
        "cache-control": "no-store",
      },
    })
  } catch {
    return NextResponse.json({ message: "We couldn't prepare your data. Check your connection and try again." }, { status: 502 })
  }
}
