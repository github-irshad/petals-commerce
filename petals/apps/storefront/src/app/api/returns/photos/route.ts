import { NextRequest, NextResponse } from "next/server"
import { getAuthHeaders } from "@lib/data/cookies"
import { forwardedClient } from "@lib/forwarded-client"

/**
 * POST /api/returns/photos: passes one return photo (#183) from the browser
 * to the backend with the shopper's HTTP-only session (a route handler, so
 * 10 MB photos aren't held to the server action body limit). Same-origin
 * only; the file name is replaced. The backend checks the bytes, re-encodes
 * and stores it privately, and answers with its id.
 */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
const MAX_BYTES = 10 * 1024 * 1024

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin")
  const site = req.headers.get("sec-fetch-site")
  if (origin !== req.nextUrl.origin || (site !== null && site !== "same-origin")) return NextResponse.json({ ok: false, message: "This request isn't allowed." }, { status: 403 })
  const auth = await getAuthHeaders()
  if (!("authorization" in auth)) return NextResponse.json({ ok: false, sessionExpired: true, message: "You've been signed out. Sign in again to add photos." }, { status: 401 })
  const length = Number(req.headers.get("content-length") ?? NaN)
  if (!Number.isFinite(length) || length <= 0) return NextResponse.json({ ok: false, message: "We couldn't read the photo. Please try again." }, { status: 411 })
  if (length > MAX_BYTES + 16 * 1024) return NextResponse.json({ ok: false, message: "Photos can be up to 10 MB each." }, { status: 413 })
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return NextResponse.json({ ok: false, message: "We couldn't read the photo. Please try again." }, { status: 400 })
  }
  const file = form.get("file")
  if (!(file instanceof File) || !file.size) return NextResponse.json({ ok: false, message: "Choose a photo." }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ ok: false, message: "Photos can be up to 10 MB each." }, { status: 413 })
  const out = new FormData()
  out.append("file", file, "photo")
  try {
    const res = await fetch(`${BASE}/store/v1/return-photos`, {
      method: "POST",
      headers: { "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "", ...auth, ...(await forwardedClient()) },
      body: out,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    })
    const data = (await res.json().catch(() => null)) as { photo?: { id: string }; message?: string } | null
    if (res.ok && data?.photo?.id) return NextResponse.json({ ok: true, id: data.photo.id })
    if (res.status === 401) return NextResponse.json({ ok: false, sessionExpired: true, message: "You've been signed out. Sign in again to add photos." }, { status: 401 })
    if (res.status === 429) return NextResponse.json({ ok: false, message: "Too many photos for now. Please wait a while and try again." }, { status: 429 })
    const msg = String(data?.message ?? "").replace(/^Invalid request:\s*/i, "")
    return NextResponse.json({ ok: false, message: res.status === 400 && msg && msg.length < 200 ? msg : "We couldn't add that photo. Please try another one." }, { status: res.status === 400 ? 400 : 502 })
  } catch {
    return NextResponse.json({ ok: false, message: "We couldn't reach the shop. Check your connection and try again." }, { status: 502 })
  }
}
