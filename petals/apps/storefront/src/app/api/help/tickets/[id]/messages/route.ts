import { NextRequest, NextResponse } from "next/server"
import { getAuthHeaders } from "@lib/data/cookies"
import { forwardedClient } from "@lib/forwarded-client"

/**
 * POST /api/help/tickets/:id/messages: the shopper's reply on their own
 * ticket (#186), with up to 3 photos, passed to the backend with their
 * HTTP-only session. Same-origin only; only the text and the photos go on,
 * with file names replaced. The backend checks ownership and every file.
 */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
const MAX_FILES = 3
const MAX_BYTES = 10 * 1024 * 1024
const ID = /^tkt_[A-Za-z0-9]{1,60}$/

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const origin = req.headers.get("origin")
  const site = req.headers.get("sec-fetch-site")
  if (origin !== req.nextUrl.origin || (site !== null && site !== "same-origin")) {
    return NextResponse.json({ ok: false, message: "This request isn't allowed." }, { status: 403 })
  }
  if (!ID.test(id)) return NextResponse.json({ ok: false, message: "We couldn't find this ticket in your account." }, { status: 404 })
  const auth = await getAuthHeaders()
  if (!("authorization" in auth)) return NextResponse.json({ ok: false, sessionExpired: true, message: "You've been signed out. Sign in again to reply." }, { status: 401 })
  const length = Number(req.headers.get("content-length") ?? NaN)
  if (!Number.isFinite(length) || length <= 0) return NextResponse.json({ ok: false, message: "We couldn't read your reply. Please try again." }, { status: 411 })
  if (length > MAX_FILES * MAX_BYTES + 64 * 1024) return NextResponse.json({ ok: false, field: "photos", message: "Photos can be up to 10 MB each." }, { status: 413 })
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return NextResponse.json({ ok: false, message: "We couldn't read your reply. Please try again." }, { status: 400 })
  }
  const files = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0)
  if (files.length > MAX_FILES) return NextResponse.json({ ok: false, field: "photos", message: `Add up to ${MAX_FILES} photos.` }, { status: 400 })
  if (files.some((f) => f.size > MAX_BYTES)) return NextResponse.json({ ok: false, field: "photos", message: "Photos can be up to 10 MB each." }, { status: 413 })
  const body = form.get("body")
  const out = new FormData()
  if (typeof body === "string") out.append("body", body.slice(0, 2000))
  files.forEach((f, i) => out.append("photos", f, `photo-${i}`))
  try {
    const res = await fetch(`${BASE}/store/v1/tickets/${id}/messages`, {
      method: "POST",
      headers: { "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "", ...auth, ...(await forwardedClient()) },
      body: out,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    })
    const data = (await res.json().catch(() => null)) as { ticket?: unknown; message?: string } | null
    if (res.status === 201 && data?.ticket) return NextResponse.json({ ok: true, ticket: data.ticket })
    if (res.status === 401) return NextResponse.json({ ok: false, sessionExpired: true, message: "You've been signed out. Sign in again to reply." }, { status: 401 })
    if (res.status === 404) return NextResponse.json({ ok: false, message: "We couldn't find this ticket in your account." }, { status: 404 })
    if (res.status === 429) return NextResponse.json({ ok: false, message: "You've sent a lot of replies in the last hour. Please wait a while." }, { status: 429 })
    if (res.status === 400) {
      const msg = String(data?.message ?? "").replace(/^Invalid request:\s*/i, "")
      const field = /photo|upload|JPG|10 MB/i.test(msg) ? "photos" : /characters|body/i.test(msg) ? "body" : undefined
      return NextResponse.json({ ok: false, field, message: field === "body" ? "Write at least 2 characters." : msg && msg.length < 300 && !/field '/.test(msg) ? msg : "We couldn't send your reply. Please check it and try again." }, { status: 400 })
    }
    return NextResponse.json({ ok: false, message: "We couldn't send your reply. Please try again." }, { status: 502 })
  } catch {
    return NextResponse.json({ ok: false, message: "We couldn't reach the shop. Check your connection and try again." }, { status: 502 })
  }
}
