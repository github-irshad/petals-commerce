import { NextRequest, NextResponse } from "next/server"
import { backend, getSellerToken } from "@lib/seller/session"

/**
 * POST /api/seller/products/import: passes a bulk upload (the CSV text and
 * the category) to the backend with the seller's session (#111). The
 * backend checks every row; this only guards the request.
 */
const MAX_BYTES = 1_000_000

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin")
  const site = req.headers.get("sec-fetch-site")
  if (origin !== req.nextUrl.origin || (site !== null && site !== "same-origin")) {
    return NextResponse.json({ ok: false, message: "This request isn't allowed." }, { status: 403 })
  }
  const token = await getSellerToken()
  if (!token) return NextResponse.json({ ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }, { status: 401 })
  const length = Number(req.headers.get("content-length") ?? NaN)
  if (Number.isFinite(length) && length > MAX_BYTES + 64 * 1024) return NextResponse.json({ ok: false, message: "The file is over 1 MB. Split it into smaller files." }, { status: 413 })
  let body: { category_id?: unknown; csv?: unknown; dry_run?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, message: "We couldn't read that file." }, { status: 400 })
  }
  if (typeof body.category_id !== "string" || typeof body.csv !== "string") return NextResponse.json({ ok: false, message: "Choose a category and a file." }, { status: 400 })
  if (body.csv.length > MAX_BYTES) return NextResponse.json({ ok: false, message: "The file is over 1 MB. Split it into smaller files." }, { status: 413 })
  const res = await backend("/seller/v1/products/import", {
    token,
    body: { category_id: body.category_id.slice(0, 60), csv: body.csv, dry_run: body.dry_run === true },
    // Creating up to 100 products takes a while.
    timeoutMs: 120_000,
  })
  if (!res.ok) return NextResponse.json({ ok: false, sessionExpired: res.status === 401, message: res.message }, { status: res.status || 502 })
  return NextResponse.json({ ok: true, ...(res.data as object) })
}
