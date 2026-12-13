import { NextRequest, NextResponse } from "next/server"
import { backend, getSellerToken } from "@lib/seller/session"

/**
 * POST /api/seller/products/:id/images: passes product photos from the
 * browser to the backend with the seller's session (#109). A route handler,
 * not a server action, so 10 MB photos aren't held to the action body limit.
 * The backend checks every file's bytes and re-encodes it.
 */
const MAX_FILES = 8
const MAX_BYTES = 10 * 1024 * 1024
const ID = /^prod_[0-9A-Z]{10,40}$/

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const origin = req.headers.get("origin")
  const site = req.headers.get("sec-fetch-site")
  if (origin !== req.nextUrl.origin || (site !== null && site !== "same-origin")) {
    return NextResponse.json({ ok: false, message: "This request isn't allowed." }, { status: 403 })
  }
  if (!ID.test(id)) return NextResponse.json({ ok: false, message: "Product not found." }, { status: 404 })
  const token = await getSellerToken()
  if (!token) return NextResponse.json({ ok: false, sessionExpired: true, message: "Your session has ended. Please sign in again." }, { status: 401 })
  const length = Number(req.headers.get("content-length") ?? NaN)
  if (!Number.isFinite(length) || length <= 0) return NextResponse.json({ ok: false, message: "We couldn't read that upload." }, { status: 411 })
  if (length > MAX_FILES * MAX_BYTES + 256 * 1024) return NextResponse.json({ ok: false, message: "Photos can be up to 10 MB each." }, { status: 413 })
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return NextResponse.json({ ok: false, message: "We couldn't read that upload." }, { status: 400 })
  }
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0)
  if (!files.length || files.length > MAX_FILES) return NextResponse.json({ ok: false, message: `Choose 1 to ${MAX_FILES} photos.` }, { status: 400 })
  if (files.some((f) => f.size > MAX_BYTES)) return NextResponse.json({ ok: false, message: "Photos can be up to 10 MB each." }, { status: 413 })
  const out = new FormData()
  // File names are never trusted or stored.
  files.forEach((f, i) => out.append("files", f, `photo-${i}`))
  const res = await backend(`/seller/v1/products/${id}/images`, { token, form: out })
  if (!res.ok) return NextResponse.json({ ok: false, sessionExpired: res.status === 401, message: res.message }, { status: res.status || 502 })
  return NextResponse.json({ ok: true })
}
