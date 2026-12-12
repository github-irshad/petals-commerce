import { NextRequest, NextResponse } from "next/server"
import { backend, getSellerToken } from "@lib/seller/session"
import type { Onboarding } from "@lib/seller/types"

/**
 * POST /api/seller/documents: passes one sign-up document from the browser
 * to the backend with the seller's session (board #101). A route handler
 * rather than a server action, so a 10 MB file isn't held to the server
 * action body limit. The backend checks the file's bytes, re-encodes
 * photos and stores it encrypted; this only checks type and size early.
 */
const TYPES = new Set(["gst_certificate", "pan_card", "cancelled_cheque", "brand_authorisation", "cosmetic_licence"])
const MAX_BYTES = 10 * 1024 * 1024

export async function POST(req: NextRequest) {
  // Same-origin only (the session cookie is SameSite=Strict as well). A
  // browser always sends Origin on a POST; a missing one is refused too.
  const origin = req.headers.get("origin")
  const site = req.headers.get("sec-fetch-site")
  if (origin !== req.nextUrl.origin || (site !== null && site !== "same-origin")) {
    return NextResponse.json({ ok: false, message: "This request isn't allowed." }, { status: 403 })
  }
  const token = await getSellerToken()
  if (!token) {
    return NextResponse.json({ ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }, { status: 401 })
  }
  // The body must declare its size, so a huge or endless upload is refused
  // before anything is read (no chunked uploads here).
  const declared = req.headers.get("content-length")
  const length = declared === null ? NaN : Number(declared)
  if (!Number.isFinite(length) || length <= 0) {
    return NextResponse.json({ ok: false, message: "We couldn't read that upload. Please try again." }, { status: 411 })
  }
  if (length > MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ ok: false, message: "Files can be up to 10 MB." }, { status: 413 })
  }
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return NextResponse.json({ ok: false, message: "We couldn't read that upload. Please try again." }, { status: 400 })
  }
  const type = form.get("type")
  const file = form.get("file")
  if (typeof type !== "string" || !TYPES.has(type)) {
    return NextResponse.json({ ok: false, message: "Choose which document this is." }, { status: 400 })
  }
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ ok: false, message: "Choose a file to upload." }, { status: 400 })
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ ok: false, message: "Files can be up to 10 MB." }, { status: 413 })
  }
  const out = new FormData()
  out.set("type", type)
  // The file name is never trusted or stored; send a neutral one.
  out.set("file", file, "upload")
  const res = await backend<{ onboarding: Onboarding }>("/seller/v1/onboarding/documents", { token, form: out })
  if (!res.ok) {
    return NextResponse.json(
      { ok: false, sessionExpired: res.status === 401, message: res.message },
      { status: res.status >= 400 ? res.status : 502 }
    )
  }
  return NextResponse.json({ ok: true, onboarding: res.data.onboarding })
}
