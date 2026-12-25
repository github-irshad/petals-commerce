import { NextRequest, NextResponse } from "next/server"
import { getAuthHeaders } from "@lib/data/cookies"
import { forwardedClient } from "@lib/forwarded-client"

/**
 * POST /api/help/tickets: passes "Report a problem" (#185) from the browser
 * to the backend with the shopper's HTTP-only session. A route handler, not
 * a server action, so 10 MB photos aren't held to the action body limit.
 * Same-origin only. Only the known fields and up to 3 photos are passed on;
 * file names are replaced. The backend checks ownership, every file's bytes
 * and re-encodes the photos.
 */
const BASE = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || "http://localhost:9000"
const MAX_FILES = 3
const MAX_BYTES = 10 * 1024 * 1024
const FIELDS = ["topic", "order_id", "package_order_id", "line_item_id", "description", "reply_via"] as const

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin")
  const site = req.headers.get("sec-fetch-site")
  if (origin !== req.nextUrl.origin || (site !== null && site !== "same-origin")) {
    return NextResponse.json({ ok: false, message: "This request isn't allowed." }, { status: 403 })
  }
  const auth = await getAuthHeaders()
  if (!("authorization" in auth)) return NextResponse.json({ ok: false, sessionExpired: true, message: "You've been signed out. Sign in again to send this." }, { status: 401 })
  const length = Number(req.headers.get("content-length") ?? NaN)
  if (!Number.isFinite(length) || length <= 0) return NextResponse.json({ ok: false, message: "We couldn't read the form. Please try again." }, { status: 411 })
  if (length > MAX_FILES * MAX_BYTES + 64 * 1024) return NextResponse.json({ ok: false, field: "photos", message: "Photos can be up to 10 MB each." }, { status: 413 })
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return NextResponse.json({ ok: false, message: "We couldn't read the form. Please try again." }, { status: 400 })
  }
  const files = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0)
  if (files.length > MAX_FILES) return NextResponse.json({ ok: false, field: "photos", message: `Add up to ${MAX_FILES} photos.` }, { status: 400 })
  if (files.some((f) => f.size > MAX_BYTES)) return NextResponse.json({ ok: false, field: "photos", message: "Photos can be up to 10 MB each." }, { status: 413 })

  const out = new FormData()
  for (const k of FIELDS) {
    const v = form.get(k)
    if (typeof v === "string" && v.trim()) out.append(k, v.slice(0, 4000))
  }
  files.forEach((f, i) => out.append("photos", f, `photo-${i}`))
  const token = form.get("turnstile")
  try {
    const res = await fetch(`${BASE}/store/v1/tickets`, {
      method: "POST",
      headers: {
        "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? "",
        ...auth,
        ...(await forwardedClient()),
        ...(typeof token === "string" && token ? { "x-turnstile-token": token.slice(0, 2048) } : {}),
      },
      body: out,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    })
    const data = (await res.json().catch(() => null)) as { ticket?: { id?: string; reference: string; reply_via: string }; message?: string } | null
    if (res.status === 201 && data?.ticket) return NextResponse.json({ ok: true, id: data.ticket.id, reference: data.ticket.reference, reply_via: data.ticket.reply_via })
    if (res.status === 401) return NextResponse.json({ ok: false, sessionExpired: true, message: "You've been signed out. Sign in again to send this." }, { status: 401 })
    if (res.status === 429) return NextResponse.json({ ok: false, message: "You've sent a lot of tickets in the last hour. Please wait a while and try again." }, { status: 429 })
    if (res.status === 404) return NextResponse.json({ ok: false, field: "order_id", message: "We couldn't find that order in your account." }, { status: 404 })
    if (res.status === 400) {
      // Our backend's 400 messages are written for people; Medusa's own validation ones are mapped by field.
      const msg = String(data?.message ?? "").replace(/^Invalid request:\s*/i, "")
      const field = /photo|upload|JPG|10 MB/i.test(msg) ? "photos" : /email|mobile|SMS|WhatsApp|reply/i.test(msg) ? "reply_via" : /characters|description/i.test(msg) ? "description" : /topic|about/i.test(msg) ? "topic" : /order|package|item/i.test(msg) ? "order_id" : undefined
      return NextResponse.json({ ok: false, field, message: msg && msg.length < 300 && !/field '/.test(msg) ? msg : "Some details aren't right. Please check the form and try again." }, { status: 400 })
    }
    return NextResponse.json({ ok: false, message: "We couldn't send your ticket. Please try again." }, { status: 502 })
  } catch {
    return NextResponse.json({ ok: false, message: "We couldn't reach the shop. Check your connection and try again." }, { status: 502 })
  }
}
